import type {
  DiagnosticSeverity,
  HotFileStat,
  ModelAggregateStat,
  ParsedSession,
  RuleFrequencyStat,
  SessionDiff,
  SuggestedGrokRule,
  ToolDiffItem,
  WorkspaceStats,
} from "./types.js";

function snapSummary(s: ParsedSession): SessionDiff["base"] {
  return {
    id: s.id,
    title: s.meta.title,
    model: s.meta.model,
    score: s.doctor.score,
    grade: s.doctor.grade,
    status: s.doctor.status,
    totalTokens: s.signals.totalTokens,
    toolCallsTotal: s.metrics.toolCallsTotal,
    toolCallsFailed: s.metrics.toolCallsFailed,
    toolFailureRate: s.metrics.toolFailureRate,
    rewindCount: s.metrics.rewindCount,
    durationMs: s.metrics.durationMs,
  };
}

/**
 * Compare two Grok Build sessions (e.g. parent vs fork, or model A vs model B).
 */
export function diffSessions(
  baseSession: ParsedSession,
  targetSession: ParsedSession,
): SessionDiff {
  const base = snapSummary(baseSession);
  const target = snapSummary(targetSession);

  const totalTokensDelta = target.totalTokens - base.totalTokens;
  const totalTokensPct =
    base.totalTokens > 0
      ? Math.round((totalTokensDelta / base.totalTokens) * 1000) / 10
      : null;

  const baseRules = new Set(
    baseSession.doctor.findings
      .filter((f) => f.severity !== "info")
      .map((f) => f.rule),
  );
  const targetRules = new Set(
    targetSession.doctor.findings
      .filter((f) => f.severity !== "info")
      .map((f) => f.rule),
  );

  const resolvedRules = Array.from(baseRules)
    .filter((r) => !targetRules.has(r))
    .sort();
  const introducedRules = Array.from(targetRules)
    .filter((r) => !baseRules.has(r))
    .sort();
  const persistentRules = Array.from(baseRules)
    .filter((r) => targetRules.has(r))
    .sort();

  const toolNames = new Set([
    ...baseSession.metrics.toolStats.map((t) => t.name),
    ...targetSession.metrics.toolStats.map((t) => t.name),
  ]);
  const baseToolMap = new Map(baseSession.metrics.toolStats.map((t) => [t.name, t]));
  const targetToolMap = new Map(targetSession.metrics.toolStats.map((t) => [t.name, t]));

  const toolDiff: ToolDiffItem[] = Array.from(toolNames)
    .map((name) => {
      const b = baseToolMap.get(name);
      const t = targetToolMap.get(name);
      return {
        name,
        baseCalls: b?.count ?? 0,
        targetCalls: t?.count ?? 0,
        baseFailed: b?.failed ?? 0,
        targetFailed: t?.failed ?? 0,
        baseAvgMs: b?.avgDurationMs ?? 0,
        targetAvgMs: t?.avgDurationMs ?? 0,
      };
    })
    .sort(
      (a, b) =>
        Math.max(b.baseCalls, b.targetCalls) - Math.max(a.baseCalls, a.targetCalls),
    );

  const baseFiles = new Set(baseSession.metrics.fileStats.map((f) => f.path));
  const targetFiles = new Set(targetSession.metrics.fileStats.map((f) => f.path));
  const sharedFiles = Array.from(baseFiles)
    .filter((p) => targetFiles.has(p))
    .sort();
  const filesOnlyInBase = Array.from(baseFiles)
    .filter((p) => !targetFiles.has(p))
    .sort();
  const filesOnlyInTarget = Array.from(targetFiles)
    .filter((p) => !baseFiles.has(p))
    .sort();

  return {
    base,
    target,
    deltas: {
      score: target.score - base.score,
      totalTokens: totalTokensDelta,
      totalTokensPct,
      toolCallsTotal: target.toolCallsTotal - base.toolCallsTotal,
      toolCallsFailed: target.toolCallsFailed - base.toolCallsFailed,
      toolFailureRatePts:
        Math.round((target.toolFailureRate - base.toolFailureRate) * 1000) / 10,
      rewindCount: target.rewindCount - base.rewindCount,
      durationMs: target.durationMs - base.durationMs,
    },
    resolvedRules,
    introducedRules,
    persistentRules,
    toolDiff,
    filesOnlyInBase,
    filesOnlyInTarget,
    sharedFiles,
  };
}

/**
 * Aggregate metrics across all discovered Grok Build sessions.
 */
export function computeWorkspaceStats(sessions: ParsedSession[]): WorkspaceStats {
  const totalSessions = sessions.length;
  let healthyCount = 0;
  let degradedCount = 0;
  let criticalCount = 0;
  let scoreSum = 0;
  let totalTokens = 0;
  let totalToolCalls = 0;
  let totalToolFailures = 0;
  let totalRewinds = 0;

  const modelMap = new Map<
    string,
    {
      sessions: number;
      scoreSum: number;
      tokens: number;
      toolCalls: number;
      toolFailures: number;
    }
  >();

  const ruleMap = new Map<
    string,
    { severity: DiagnosticSeverity; count: number; sessionIds: Set<string> }
  >();

  const fileMap = new Map<
    string,
    { edits: number; reads: number; failures: number; sessionIds: Set<string> }
  >();

  const wsMap = new Map<
    string,
    { sessions: number; scoreSum: number; tokens: number }
  >();

  const sevRank: Record<DiagnosticSeverity, number> = {
    error: 0,
    warn: 1,
    info: 2,
  };

  for (const s of sessions) {
    if (s.doctor.status === "healthy") healthyCount++;
    else if (s.doctor.status === "degraded") degradedCount++;
    else criticalCount++;

    scoreSum += s.doctor.score;
    totalTokens += s.signals.totalTokens;
    totalToolCalls += s.metrics.toolCallsTotal;
    totalToolFailures += s.metrics.toolCallsFailed;
    totalRewinds += s.metrics.rewindCount;

    // By Model
    const model = s.meta.model || "unknown";
    const m = modelMap.get(model) ?? {
      sessions: 0,
      scoreSum: 0,
      tokens: 0,
      toolCalls: 0,
      toolFailures: 0,
    };
    m.sessions++;
    m.scoreSum += s.doctor.score;
    m.tokens += s.signals.totalTokens;
    m.toolCalls += s.metrics.toolCallsTotal;
    m.toolFailures += s.metrics.toolCallsFailed;
    modelMap.set(model, m);

    // By Workspace
    const cwd = s.meta.cwd || "(unknown)";
    const ws = wsMap.get(cwd) ?? { sessions: 0, scoreSum: 0, tokens: 0 };
    ws.sessions++;
    ws.scoreSum += s.doctor.score;
    ws.tokens += s.signals.totalTokens;
    wsMap.set(cwd, ws);

    // Doctor Rules
    for (const f of s.doctor.findings) {
      if (f.severity === "info") continue;
      const existing = ruleMap.get(f.rule);
      if (!existing) {
        ruleMap.set(f.rule, {
          severity: f.severity,
          count: 1,
          sessionIds: new Set([s.id]),
        });
      } else {
        existing.count++;
        existing.sessionIds.add(s.id);
        if (sevRank[f.severity] < sevRank[existing.severity]) {
          existing.severity = f.severity;
        }
      }
    }

    // Hot Files
    for (const f of s.metrics.fileStats) {
      const existing = fileMap.get(f.path) ?? {
        edits: 0,
        reads: 0,
        failures: 0,
        sessionIds: new Set<string>(),
      };
      existing.edits += f.edits;
      existing.reads += f.reads;
      existing.failures += f.failures;
      existing.sessionIds.add(s.id);
      fileMap.set(f.path, existing);
    }
  }

  const byModel: ModelAggregateStat[] = Array.from(modelMap.entries())
    .map(([model, m]) => ({
      model,
      sessions: m.sessions,
      avgScore: Math.round(m.scoreSum / m.sessions),
      totalTokens: m.tokens,
      avgTokens: Math.round(m.tokens / m.sessions),
      toolCallsTotal: m.toolCalls,
      toolCallsFailed: m.toolFailures,
      toolFailureRate: m.toolCalls > 0 ? m.toolFailures / m.toolCalls : 0,
    }))
    .sort((a, b) => b.sessions - a.sessions || b.totalTokens - a.totalTokens);

  const topRules: RuleFrequencyStat[] = Array.from(ruleMap.entries())
    .map(([rule, r]) => ({
      rule,
      severity: r.severity,
      count: r.count,
      sessionsAffected: r.sessionIds.size,
    }))
    .sort((a, b) => b.count - a.count || sevRank[a.severity] - sevRank[b.severity]);

  const hotFiles: HotFileStat[] = Array.from(fileMap.entries())
    .map(([filePath, f]) => ({
      path: filePath,
      totalEdits: f.edits,
      totalReads: f.reads,
      totalFailures: f.failures,
      sessionsTouched: f.sessionIds.size,
    }))
    .sort(
      (a, b) =>
        b.totalEdits - a.totalEdits ||
        b.totalFailures - a.totalFailures ||
        b.totalReads - a.totalReads,
    )
    .slice(0, 15);

  const workspaces = Array.from(wsMap.entries())
    .map(([cwd, w]) => ({
      cwd,
      sessions: w.sessions,
      avgScore: Math.round(w.scoreSum / w.sessions),
      totalTokens: w.tokens,
    }))
    .sort((a, b) => b.sessions - a.sessions);

  return {
    totalSessions,
    healthyCount,
    degradedCount,
    criticalCount,
    avgHealthScore: totalSessions > 0 ? Math.round(scoreSum / totalSessions) : 0,
    totalTokens,
    totalToolCalls,
    totalToolFailures,
    overallToolFailureRate:
      totalToolCalls > 0 ? totalToolFailures / totalToolCalls : 0,
    totalRewinds,
    byModel,
    topRules,
    hotFiles,
    workspaces,
  };
}

/**
 * Deterministically synthesize actionable `GROK.md` guardrail rules from
 * recurring failures, file thrashing, rewind churn, and stalls across sessions
 * (works completely offline without XAI_API_KEY).
 */
export function suggestGrokMdRules(sessions: ParsedSession[]): SuggestedGrokRule[] {
  const rules: SuggestedGrokRule[] = [];
  if (sessions.length === 0) return rules;

  // 1. Repeatedly failing shell commands
  const failedCommands = new Map<string, { fails: number; sessions: Set<string> }>();
  for (const s of sessions) {
    for (const tc of s.toolCalls) {
      if (tc.status !== "failed") continue;
      if (typeof tc.input === "object" && tc.input !== null) {
        const rec = tc.input as Record<string, unknown>;
        const cmd = typeof rec.command === "string" ? rec.command.trim() : undefined;
        if (cmd) {
          const entry = failedCommands.get(cmd) ?? { fails: 0, sessions: new Set() };
          entry.fails++;
          entry.sessions.add(s.id);
          failedCommands.set(cmd, entry);
        }
      }
    }
  }
  const sortedCmds = Array.from(failedCommands.entries())
    .filter(([, v]) => v.fails >= 2)
    .sort((a, b) => b[1].fails - a[1].fails);

  for (const [cmd, info] of sortedCmds.slice(0, 3)) {
    rules.push({
      id: `cmd-${rules.length + 1}`,
      category: "commands",
      rule: `Stop after 2 consecutive failures of \`${cmd}\`; inspect stderr and environment/lock state before retrying.`,
      evidence: `Failed ${info.fails}x across ${info.sessions.size} session(s).`,
      sessionsCount: info.sessions.size,
    });
  }

  // 2. Frequently thrashed files (>= 4 edits across sessions)
  const stats = computeWorkspaceStats(sessions);
  for (const f of stats.hotFiles.filter((x) => x.totalEdits >= 4).slice(0, 3)) {
    rules.push({
      id: `file-${rules.length + 1}`,
      category: "files",
      rule: `Read \`${f.path}\` in full and confirm a plan before editing; avoid incremental trial-and-error patches.`,
      evidence: `Edited ${f.totalEdits}x (${f.totalFailures} failure(s)) across ${f.sessionsTouched} session(s).`,
      sessionsCount: f.sessionsTouched,
    });
  }

  // 3. Rewind churn
  const rewindSessions = sessions.filter((s) => s.metrics.rewindCount >= 3);
  if (rewindSessions.length > 0) {
    rules.push({
      id: "workflow-rewind",
      category: "workflow",
      rule: "Break multi-file refactors into smaller verified milestones or fork sessions before risky architectural changes.",
      evidence: `${rewindSessions.length} session(s) recorded 3+ /rewind rollbacks.`,
      sessionsCount: rewindSessions.length,
    });
  }

  // 4. Dangling tools or long stalls
  const stallOrDangling = sessions.filter(
    (s) => s.metrics.toolCallsPending > 0 || s.metrics.longestGapMs >= 90_000,
  );
  if (stallOrDangling.length > 0) {
    rules.push({
      id: "stability-timeouts",
      category: "stability",
      rule: "Run integration tests and long-lived shell commands with explicit timeouts so ACP tool streams cannot hang.",
      evidence: `Detected dangling tool calls or >=90s stream stalls in ${stallOrDangling.length} session(s).`,
      sessionsCount: stallOrDangling.length,
    });
  }

  // 5. High token burn under instability
  const highBurn = sessions.filter((s) =>
    s.doctor.findings.some((f) => f.rule === "token-burn-efficiency"),
  );
  if (highBurn.length > 0) {
    rules.push({
      id: "workflow-compact",
      category: "workflow",
      rule: "Compact or fork the session after resolving root build/test failures so stale stack traces do not inflate context.",
      evidence: `High unstable token burn observed in ${highBurn.length} session(s).`,
      sessionsCount: highBurn.length,
    });
  }

  return rules;
}

export function formatSuggestedRulesMarkdown(rules: SuggestedGrokRule[]): string {
  const lines: string[] = [];
  lines.push("<!-- grok-trace:rules:start -->");
  lines.push("## Guardrails (generated by grok-trace)");
  lines.push("");
  if (rules.length === 0) {
    lines.push("- All analyzed sessions are healthy; no recurring failure guardrails needed.");
  } else {
    for (const r of rules) {
      lines.push(`- ${r.rule} _(${r.evidence})_`);
    }
  }
  lines.push("<!-- grok-trace:rules:end -->");
  return lines.join("\n") + "\n";
}
