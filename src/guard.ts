import readline from "node:readline";
import type { Readable } from "node:stream";
import type { GuardAlert, GuardSummary, GuardThresholds } from "./types.js";

export const DEFAULT_GUARD_THRESHOLDS: GuardThresholds = {
  maxConsecutiveFailures: 3,
  maxRetries: 4,
  maxFileEdits: 6,
  maxTotalFailures: 8,
};

interface ActiveTool {
  id: string;
  name: string;
  target: string;
  filePath?: string;
  isEdit: boolean;
  failedCounted: boolean;
}

function asStr(v: unknown): string | undefined {
  return typeof v === "string" && v.length > 0 ? v : undefined;
}

function extractTarget(
  update: Record<string, unknown>,
  name: string,
  title: string,
): { target: string; filePath?: string } {
  let filePath: string | undefined;
  if (Array.isArray(update.locations)) {
    for (const loc of update.locations) {
      if (typeof loc === "object" && loc !== null) {
        const p = asStr((loc as Record<string, unknown>).path);
        if (p) {
          filePath = p;
          break;
        }
      }
    }
  }
  const input = update.rawInput ?? update.input ?? update.arguments ?? update.args;
  if (!filePath && typeof input === "object" && input !== null) {
    const rec = input as Record<string, unknown>;
    filePath =
      asStr(rec.path) ??
      asStr(rec.file_path) ??
      asStr(rec.filePath) ??
      asStr(rec.target_file);
  }
  if (filePath) return { target: `${name}::${filePath.toLowerCase()}`, filePath };
  if (typeof input === "object" && input !== null) {
    const rec = input as Record<string, unknown>;
    const cmd = asStr(rec.command) ?? asStr(rec.cmd) ?? asStr(rec.query);
    if (cmd) return { target: `${name}::${cmd.trim().slice(0, 80).toLowerCase()}` };
  }
  return { target: `${name}::${title.slice(0, 60).toLowerCase()}` };
}

function isEditTool(name: string, kind?: string): boolean {
  const k = (kind ?? "").toLowerCase();
  if (k === "edit" || k === "write" || k === "delete") return true;
  return /edit|write|patch|replace|apply_diff|create_file|str_replace|modify/.test(
    name.toLowerCase(),
  );
}

/**
 * Stateful real-time circuit breaker for streaming ACP `updates.jsonl` lines.
 * Detects retry loops, consecutive failures, file thrashing, and total failure budget breaches.
 */
export class StreamGuard {
  private readonly thresholds: GuardThresholds;
  private readonly tools = new Map<string, ActiveTool>();
  private readonly fileEdits = new Map<string, number>();
  private readonly alerts: GuardAlert[] = [];
  private readonly emittedKeys = new Set<string>();

  private linesProcessed = 0;
  private malformedLines = 0;
  private toolCallsSeen = 0;
  private toolFailuresSeen = 0;

  private lastTargetKey = "";
  private consecutiveTargetCount = 0;
  private lastFailedTool = "";
  private consecutiveFailureCount = 0;

  constructor(thresholds: Partial<GuardThresholds> = {}) {
    this.thresholds = { ...DEFAULT_GUARD_THRESHOLDS, ...thresholds };
  }

  private emitOnce(key: string, alert: GuardAlert): GuardAlert | undefined {
    if (this.emittedKeys.has(key)) return undefined;
    this.emittedKeys.add(key);
    this.alerts.push(alert);
    return alert;
  }

  public processLine(rawLine: string, lineNumber?: number): GuardAlert[] {
    const trimmed = rawLine.trim();
    if (!trimmed) return [];
    this.linesProcessed++;
    const line = lineNumber ?? this.linesProcessed;

    let parsed: unknown;
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      this.malformedLines++;
      return [];
    }
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
      this.malformedLines++;
      return [];
    }

    const record = parsed as Record<string, unknown>;
    let update: Record<string, unknown> = record;
    if (typeof record.params === "object" && record.params !== null) {
      const p = record.params as Record<string, unknown>;
      if (typeof p.update === "object" && p.update !== null) {
        update = p.update as Record<string, unknown>;
      }
    } else if (typeof record.update === "object" && record.update !== null) {
      update = record.update as Record<string, unknown>;
    }

    const type = (
      asStr(update.sessionUpdate) ??
      asStr(update.kind) ??
      asStr(update.type) ??
      ""
    ).toLowerCase();

    const ts =
      asStr(record.timestamp) ??
      asStr(update.timestamp) ??
      new Date().toISOString();

    const newAlerts: GuardAlert[] = [];

    if (type === "tool_call") {
      this.toolCallsSeen++;
      const id =
        asStr(update.toolCallId) ??
        asStr(update.tool_call_id) ??
        asStr(update.id) ??
        `tc_${this.toolCallsSeen}`;
      const title =
        asStr(update.title) ?? asStr(update.name) ?? asStr(update.tool) ?? "tool";
      const name =
        asStr(update.toolName) ??
        asStr(update.name) ??
        asStr(update.tool) ??
        title.split(/\s+/)[0] ??
        "tool";
      const kind = asStr(update.toolKind) ?? asStr(update.category);
      const { target, filePath } = extractTarget(update, name, title);
      const isEdit = isEditTool(name, kind);

      this.tools.set(id, {
        id,
        name,
        target,
        filePath,
        isEdit,
        failedCounted: false,
      });

      // Track consecutive retry loop on identical target
      if (target === this.lastTargetKey) {
        this.consecutiveTargetCount++;
      } else {
        this.lastTargetKey = target;
        this.consecutiveTargetCount = 1;
      }

      if (this.consecutiveTargetCount >= this.thresholds.maxRetries) {
        const alert = this.emitOnce(`retry:${target}`, {
          rule: "retry-loop",
          line,
          toolName: name,
          target: filePath ?? title,
          message: `Retry loop tripped: "${name}" invoked ${this.consecutiveTargetCount}x consecutively on "${filePath ?? title}" (limit ${this.thresholds.maxRetries}).`,
          timestamp: ts,
        });
        if (alert) newAlerts.push(alert);
      }

      // Track file thrashing
      if (isEdit && filePath) {
        const count = (this.fileEdits.get(filePath) ?? 0) + 1;
        this.fileEdits.set(filePath, count);
        if (count >= this.thresholds.maxFileEdits) {
          const alert = this.emitOnce(`thrash:${filePath}`, {
            rule: "file-thrashing",
            line,
            toolName: name,
            target: filePath,
            message: `File thrashing tripped: "${filePath}" edited ${count} times (limit ${this.thresholds.maxFileEdits}).`,
            timestamp: ts,
          });
          if (alert) newAlerts.push(alert);
        }
      }
    }

    if (type === "tool_call_update" || type === "tool_call") {
      const status = (asStr(update.status) ?? "").toLowerCase();
      const id =
        asStr(update.toolCallId) ??
        asStr(update.tool_call_id) ??
        asStr(update.id);
      const active = id ? this.tools.get(id) : undefined;
      const toolName = active?.name ?? asStr(update.name) ?? "tool";

      if (status === "failed" || status === "error" || status === "errored") {
        if (!active || !active.failedCounted) {
          if (active) active.failedCounted = true;
          this.toolFailuresSeen++;

          if (toolName === this.lastFailedTool) {
            this.consecutiveFailureCount++;
          } else {
            this.lastFailedTool = toolName;
            this.consecutiveFailureCount = 1;
          }

          if (this.consecutiveFailureCount >= this.thresholds.maxConsecutiveFailures) {
            const alert = this.emitOnce(`consec-fail:${toolName}`, {
              rule: "consecutive-failures",
              line,
              toolName,
              target: active?.filePath,
              message: `Consecutive failure circuit breaker tripped: "${toolName}" failed ${this.consecutiveFailureCount}x in a row (limit ${this.thresholds.maxConsecutiveFailures}).`,
              timestamp: ts,
            });
            if (alert) newAlerts.push(alert);
          }

          if (this.toolFailuresSeen >= this.thresholds.maxTotalFailures) {
            const alert = this.emitOnce("failure-budget", {
              rule: "failure-budget",
              line,
              toolName,
              message: `Failure budget exceeded: ${this.toolFailuresSeen} total tool failures (limit ${this.thresholds.maxTotalFailures}).`,
              timestamp: ts,
            });
            if (alert) newAlerts.push(alert);
          }
        }
      } else if (
        status === "completed" ||
        status === "succeeded" ||
        status === "success" ||
        status === "ok"
      ) {
        this.consecutiveFailureCount = 0;
        this.lastFailedTool = "";
      }
    }

    return newAlerts;
  }

  public getSummary(): GuardSummary {
    return {
      linesProcessed: this.linesProcessed,
      malformedLines: this.malformedLines,
      toolCallsSeen: this.toolCallsSeen,
      toolFailuresSeen: this.toolFailuresSeen,
      tripped: this.alerts.length > 0,
      alerts: [...this.alerts],
    };
  }
}

export interface RunGuardOptions {
  thresholds?: Partial<GuardThresholds>;
  passthrough?: boolean;
  onLine?: (line: string) => void;
  onAlert?: (alert: GuardAlert) => void;
}

export async function runGuardStream(
  input: Readable,
  options: RunGuardOptions = {},
): Promise<GuardSummary> {
  const guard = new StreamGuard(options.thresholds);
  const rl = readline.createInterface({ input, crlfDelay: Infinity });
  let lineNo = 0;

  for await (const line of rl) {
    lineNo++;
    if (options.passthrough && options.onLine) {
      options.onLine(line);
    }
    const alerts = guard.processLine(line, lineNo);
    if (options.onAlert) {
      for (const a of alerts) options.onAlert(a);
    }
  }

  return guard.getSummary();
}
