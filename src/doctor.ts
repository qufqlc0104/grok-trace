import type {
  DiagnosticFinding,
  DoctorReport,
  PlanTask,
  RewindPoint,
  SessionMetrics,
  SessionSignals,
  TimelineEvent,
  ToolCallRecord,
} from "./types.js";

export interface DoctorInput {
  timeline: TimelineEvent[];
  toolCalls: ToolCallRecord[];
  plan: PlanTask[];
  rewindPoints: RewindPoint[];
  signals: SessionSignals;
  metrics: SessionMetrics;
}

function normalizeTargetKey(tc: ToolCallRecord): string {
  if (tc.filePath) return `${tc.name}::${tc.filePath.toLowerCase()}`;
  if (typeof tc.input === "object" && tc.input !== null) {
    const rec = tc.input as Record<string, unknown>;
    const cmd = rec.command ?? rec.cmd ?? rec.query ?? rec.pattern;
    if (typeof cmd === "string" && cmd.trim()) {
      return `${tc.name}::${cmd.trim().slice(0, 80).toLowerCase()}`;
    }
  }
  return `${tc.name}::${tc.title.slice(0, 60).toLowerCase()}`;
}

function findEventIndicesForTools(
  timeline: TimelineEvent[],
  toolIds: Set<string>,
): number[] {
  const indices: number[] = [];
  for (const ev of timeline) {
    if (ev.toolCall && toolIds.has(ev.toolCall.toolCallId)) {
      indices.push(ev.index);
    }
  }
  return indices;
}

export function analyzeSession(input: DoctorInput): DoctorReport {
  const findings: DiagnosticFinding[] = [];
  const { timeline, toolCalls, plan, rewindPoints, signals, metrics } = input;

  // 1. ACP Stream Integrity (malformed JSONL lines)
  if (metrics.malformedLineCount > 0) {
    findings.push({
      id: "acp-malformed-lines",
      rule: "acp-stream-integrity",
      severity: "error",
      title: `${metrics.malformedLineCount} malformed JSONL line(s) in session stream`,
      detail:
        "One or more lines in updates.jsonl / rewind_points.jsonl failed JSON parsing. This usually indicates an abrupt process termination or partial disk flush.",
      recommendation:
        "Check if grok-build exited unexpectedly (SIGKILL/OOM) and inspect the tail of updates.jsonl before resuming.",
      eventIndices: [],
      penalty: Math.min(20, 10 + metrics.malformedLineCount * 3),
    });
  }

  // 2. Tool Retry Loop detection (3+ consecutive identical target or consecutive failures on same tool)
  if (toolCalls.length >= 3) {
    let runStart = 0;
    while (runStart < toolCalls.length) {
      const startTc = toolCalls[runStart]!;
      const startKey = normalizeTargetKey(startTc);
      let runEnd = runStart;

      while (runEnd + 1 < toolCalls.length) {
        const nextTc = toolCalls[runEnd + 1]!;
        const sameTarget = normalizeTargetKey(nextTc) === startKey;
        const consecutiveSameToolFailure =
          nextTc.name === startTc.name &&
          startTc.status === "failed" &&
          nextTc.status === "failed";
        if (sameTarget || consecutiveSameToolFailure) {
          runEnd++;
        } else {
          break;
        }
      }

      const runLen = runEnd - runStart + 1;
      const slice = toolCalls.slice(runStart, runEnd + 1);
      const failedInRun = slice.filter((t) => t.status === "failed").length;

      if (runLen >= 3 && (failedInRun >= 2 || runLen >= 4)) {
        const ids = new Set(slice.map((t) => t.toolCallId));
        const severity = failedInRun >= 3 || runLen >= 5 ? "error" : "warn";
        findings.push({
          id: `retry-loop-${runStart}`,
          rule: "tool-retry-loop",
          severity,
          title: `Tool retry loop on "${startTc.name}" (${runLen}x consecutive, ${failedInRun} failed)`,
          detail: `Target "${startTc.filePath ?? startTc.title}" was invoked ${runLen} times in a row without breaking out of the loop.`,
          recommendation:
            "Add explicit tool constraints or pre-flight test commands to GROK.md, or interrupt and re-scope the prompt when a command fails twice.",
          eventIndices: findEventIndicesForTools(timeline, ids),
          penalty: severity === "error" ? 22 : 12,
        });
      }
      runStart = runEnd + 1;
    }
  }

  // 3. File Thrashing detection (same file edited repeatedly)
  for (const fileStat of metrics.fileStats) {
    if (fileStat.edits >= 4) {
      const severity = fileStat.edits >= 7 ? "error" : "warn";
      findings.push({
        id: `file-thrash-${fileStat.path}`,
        rule: "file-thrashing",
        severity,
        title: `File thrashing detected: ${fileStat.path} (${fileStat.edits} edits)`,
        detail: `${fileStat.path} was modified ${fileStat.edits} times (${fileStat.failures} tool failure(s)) during this session, suggesting trial-and-error patching.`,
        recommendation:
          "Switch to Plan Mode before editing complex files, or run targeted unit tests/typecheck after reading the full file context first.",
        eventIndices: fileStat.eventIndices,
        penalty: severity === "error" ? 18 : 10,
      });
    }
  }

  // 4. High Tool Failure Rate
  if (metrics.toolCallsTotal >= 3 && metrics.toolFailureRate >= 0.2) {
    const pct = Math.round(metrics.toolFailureRate * 100);
    const severity = metrics.toolFailureRate >= 0.35 ? "error" : "warn";
    const failedIds = new Set(
      toolCalls.filter((t) => t.status === "failed").map((t) => t.toolCallId),
    );
    findings.push({
      id: "high-tool-failure-rate",
      rule: "high-tool-failure-rate",
      severity,
      title: `Elevated tool failure rate (${metrics.toolCallsFailed}/${metrics.toolCallsTotal} = ${pct}%)`,
      detail: `${metrics.toolCallsFailed} out of ${metrics.toolCallsTotal} tool invocations ended in failure.`,
      recommendation:
        "Inspect stderr outputs from failed calls; document project build/test commands and environment assumptions in GROK.md.",
      eventIndices: findEventIndicesForTools(timeline, failedIds),
      penalty: severity === "error" ? 18 : 10,
    });
  }

  // 5. Dangling / Unfinished Tool Calls
  const dangling = toolCalls.filter(
    (t) => t.status === "pending" || t.status === "in_progress",
  );
  if (dangling.length > 0) {
    const ids = new Set(dangling.map((t) => t.toolCallId));
    findings.push({
      id: "dangling-tool-calls",
      rule: "dangling-tool-calls",
      severity: "warn",
      title: `${dangling.length} dangling tool call(s) never reached a terminal status`,
      detail: `Tool call(s) ${dangling
        .slice(0, 3)
        .map((d) => `${d.name}(${d.toolCallId})`)
        .join(", ")} stayed pending/in_progress when the stream ended.`,
      recommendation:
        "Verify whether the session is still running live, or if a subprocess hung / ACP client disconnected before tool_call_update arrived.",
      eventIndices: findEventIndicesForTools(timeline, ids),
      penalty: 10,
    });
  }

  // 6. Rewind Churn
  if (rewindPoints.length >= 3) {
    const severity = rewindPoints.length >= 5 ? "error" : "warn";
    const rewindEventIndices = timeline
      .filter((e) => e.kind === "rewind")
      .map((e) => e.index);
    findings.push({
      id: "rewind-churn",
      rule: "rewind-churn",
      severity,
      title: `Frequent /rewind rollbacks (${rewindPoints.length} checkpoints)`,
      detail: `The session recorded ${rewindPoints.length} rewind checkpoints, indicating repeated backtracking or undesired edits.`,
      recommendation:
        "Fork sessions at major milestones or tighten acceptance criteria before letting the agent execute multi-file edits.",
      eventIndices: rewindEventIndices,
      penalty: severity === "error" ? 16 : 10,
    });
  } else if (rewindPoints.length > 0) {
    const rewindEventIndices = timeline
      .filter((e) => e.kind === "rewind")
      .map((e) => e.index);
    findings.push({
      id: "rewind-present",
      rule: "rewind-churn",
      severity: "info",
      title: `${rewindPoints.length} /rewind checkpoint(s) recorded`,
      detail:
        "Session contains rollback checkpoint(s). Inspect surrounding turns to confirm whether the agent recovered cleanly.",
      recommendation: "Review the diff before and after the rewind checkpoint.",
      eventIndices: rewindEventIndices,
      penalty: 0,
    });
  }

  // 7. Plan Drift (tasks stuck in_progress or failed, or low completion)
  if (plan.length > 0) {
    const stuck = plan.filter(
      (p) => p.status === "in_progress" || p.status === "failed",
    );
    const completionRatio = metrics.planCompleted / plan.length;
    if (stuck.length > 0 || completionRatio < 0.5) {
      const planEventIndices = timeline
        .filter((e) => e.kind === "plan_update")
        .map((e) => e.index);
      findings.push({
        id: "plan-drift",
        rule: "plan-drift",
        severity: "warn",
        title: `Unfinished plan (${metrics.planCompleted}/${plan.length} completed, ${stuck.length} stuck/failed)`,
        detail: `Plan tasks left incomplete: ${plan
          .filter((p) => p.status !== "completed" && p.status !== "skipped")
          .slice(0, 3)
          .map((p) => `"${p.title}" [${p.status}]`)
          .join(", ")}.`,
        recommendation:
          "Resume the session with `/resume` or explicitly instruct the agent to reconcile remaining plan items.",
        eventIndices: planEventIndices,
        penalty: 8,
      });
    }
  }

  // 8. Latency / Silent Stall between ACP Events
  if (metrics.longestGapMs >= 90_000) {
    const gapSec = Math.round(metrics.longestGapMs / 1000);
    const severity = metrics.longestGapMs >= 300_000 ? "error" : "warn";
    findings.push({
      id: "stream-latency-stall",
      rule: "stream-latency-stall",
      severity,
      title: `Long stall detected between ACP events (${gapSec}s gap)`,
      detail: `The largest gap between consecutive timestamped events was ${gapSec} seconds.`,
      recommendation:
        "Check if the stall occurred during a blocking shell command (missing timeout), user approval wait, or upstream model latency spike.",
      eventIndices: [],
      penalty: severity === "error" ? 14 : 8,
    });
  }

  // 9. Token Burn Efficiency under High Waste
  if (
    signals.totalTokens >= 150_000 &&
    (metrics.toolFailureRate >= 0.2 || rewindPoints.length >= 2)
  ) {
    findings.push({
      id: "token-burn-waste",
      rule: "token-burn-efficiency",
      severity: "warn",
      title: `High token burn during unstable run (${signals.totalTokens.toLocaleString()} tokens)`,
      detail:
        "Large cumulative token consumption combined with elevated failures or rewinds indicates context bloat from repeated error traces.",
      recommendation:
        "Compact or fork the session after resolving root errors so stale failure logs stop inflating every subsequent turn.",
      eventIndices: [],
      penalty: 10,
    });
  }

  const totalPenalty = findings.reduce((sum, f) => sum + f.penalty, 0);
  const score = Math.max(0, Math.min(100, 100 - totalPenalty));

  const grade: DoctorReport["grade"] =
    score >= 90
      ? "A"
      : score >= 75
        ? "B"
        : score >= 60
          ? "C"
          : score >= 45
            ? "D"
            : "F";

  const errorCount = findings.filter((f) => f.severity === "error").length;
  const warnCount = findings.filter((f) => f.severity === "warn").length;

  const status: DoctorReport["status"] =
    score < 55 || errorCount >= 2
      ? "critical"
      : score < 80 || errorCount >= 1 || warnCount >= 1
        ? "degraded"
        : "healthy";

  const summary =
    findings.filter((f) => f.severity !== "info").length === 0
      ? `Healthy session (${score}/100). No retry loops, file thrashing, or stream anomalies detected.`
      : `${errorCount} error(s), ${warnCount} warning(s) detected — health score ${score}/100 (Grade ${grade}).`;

  // Sort findings: error -> warn -> info, then by penalty descending
  const sevOrder = { error: 0, warn: 1, info: 2 };
  findings.sort(
    (a, b) => sevOrder[a.severity] - sevOrder[b.severity] || b.penalty - a.penalty,
  );

  return { score, grade, status, findings, summary };
}
