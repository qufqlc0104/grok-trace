import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { analyzeSession } from "./doctor.js";
import type {
  FileTouchStat,
  ParsedSession,
  PlanTask,
  RewindPoint,
  SessionListItem,
  SessionMetrics,
  SessionSignals,
  SessionSummaryMeta,
  TimelineEvent,
  ToolCallRecord,
  ToolStat,
  ToolStatus,
} from "./types.js";

/**
 * Resolve the sessions root directory following xai-org/grok-build conventions:
 * 1. Explicit `customDir` (either `<dir>` directly or `<dir>/sessions`)
 * 2. `$GROK_HOME/sessions`
 * 3. `~/.grok/sessions`
 */
export function resolveSessionsRoot(customDir?: string): string {
  if (customDir) {
    const resolved = path.resolve(customDir);
    const nested = path.join(resolved, "sessions");
    if (fs.existsSync(nested) && fs.statSync(nested).isDirectory()) {
      return nested;
    }
    return resolved;
  }

  const grokHome = process.env.GROK_HOME?.trim();
  if (grokHome) {
    return path.join(path.resolve(grokHome), "sessions");
  }
  return path.join(os.homedir(), ".grok", "sessions");
}

/**
 * Decode `<encoded-cwd>` folder name back to workspace path.
 * Supports Grok Build's `.cwd` fallback file for long paths (>255 bytes)
 * as well as standard URL-encoded paths.
 */
export function decodeWorkspaceDir(encodedDirPath: string, encodedName: string): string {
  const cwdFile = path.join(encodedDirPath, ".cwd");
  if (fs.existsSync(cwdFile)) {
    try {
      const content = fs.readFileSync(cwdFile, "utf8").trim();
      if (content) return content;
    } catch {
      // Fallback to URI decoding below
    }
  }

  try {
    return decodeURIComponent(encodedName);
  } catch {
    return encodedName;
  }
}

function readJsonSafe(filePath: string): Record<string, unknown> | undefined {
  if (!fs.existsSync(filePath)) return undefined;
  try {
    const raw = fs.readFileSync(filePath, "utf8").trim();
    if (!raw) return undefined;
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed === "object" && parsed !== null) {
      return parsed as Record<string, unknown>;
    }
    return undefined;
  } catch {
    return undefined;
  }
}

function readJsonAnySafe(filePath: string): unknown {
  if (!fs.existsSync(filePath)) return undefined;
  try {
    const raw = fs.readFileSync(filePath, "utf8").trim();
    if (!raw) return undefined;
    return JSON.parse(raw);
  } catch {
    return undefined;
  }
}

interface JsonlReadResult {
  records: Array<{ line: number; data: Record<string, unknown> }>;
  rawLineCount: number;
  malformedLineCount: number;
}

function readJsonlSafe(filePath: string): JsonlReadResult {
  if (!fs.existsSync(filePath)) {
    return { records: [], rawLineCount: 0, malformedLineCount: 0 };
  }
  const content = fs.readFileSync(filePath, "utf8");
  const lines = content.split(/\r?\n/);
  const records: Array<{ line: number; data: Record<string, unknown> }> = [];
  let rawLineCount = 0;
  let malformedLineCount = 0;

  for (let i = 0; i < lines.length; i++) {
    const trimmed = lines[i]!.trim();
    if (!trimmed) continue;
    rawLineCount++;
    try {
      const parsed: unknown = JSON.parse(trimmed);
      if (typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)) {
        records.push({ line: i + 1, data: parsed as Record<string, unknown> });
      } else {
        malformedLineCount++;
      }
    } catch {
      malformedLineCount++;
    }
  }

  return { records, rawLineCount, malformedLineCount };
}

function asString(val: unknown): string | undefined {
  return typeof val === "string" && val.length > 0 ? val : undefined;
}

function asNumber(val: unknown): number | undefined {
  return typeof val === "number" && Number.isFinite(val) ? val : undefined;
}

function normalizeTimestamp(val: unknown): string | undefined {
  if (typeof val === "string" && val.trim()) {
    const ms = Date.parse(val);
    if (!Number.isNaN(ms)) return new Date(ms).toISOString();
    return val;
  }
  if (typeof val === "number" && Number.isFinite(val)) {
    // Support seconds or milliseconds epoch
    const ms = val < 1e12 ? val * 1000 : val;
    return new Date(ms).toISOString();
  }
  return undefined;
}

function normalizeToolStatus(raw: unknown): ToolStatus {
  const s = typeof raw === "string" ? raw.toLowerCase().trim() : "";
  if (s === "pending" || s === "queued" || s === "waiting") return "pending";
  if (s === "in_progress" || s === "running" || s === "executing") return "in_progress";
  if (s === "completed" || s === "success" || s === "succeeded" || s === "ok" || s === "done") {
    return "completed";
  }
  if (s === "failed" || s === "error" || s === "errored") return "failed";
  if (s === "cancelled" || s === "canceled" || s === "aborted") return "cancelled";
  return "unknown";
}

function normalizePlanStatus(raw: unknown): PlanTask["status"] {
  const s = typeof raw === "string" ? raw.toLowerCase().trim() : "";
  if (s === "completed" || s === "done") return "completed";
  if (s === "in_progress" || s === "active" || s === "running") return "in_progress";
  if (s === "pending" || s === "todo" || s === "open") return "pending";
  if (s === "failed" || s === "error") return "failed";
  if (s === "skipped" || s === "cancelled" || s === "canceled") return "skipped";
  return "unknown";
}

function extractTextContent(node: unknown): string {
  if (typeof node === "string") return node;
  if (Array.isArray(node)) {
    return node.map(extractTextContent).filter(Boolean).join("\n");
  }
  if (typeof node === "object" && node !== null) {
    const rec = node as Record<string, unknown>;
    if (typeof rec.text === "string") return rec.text;
    if (rec.content !== undefined) return extractTextContent(rec.content);
    if (typeof rec.message === "string") return rec.message;
    if (typeof rec.output === "string") return rec.output;
    if (typeof rec.result === "string") return rec.result;
    if (typeof rec.diff === "string") return rec.diff;
  }
  return "";
}

function extractFilePath(
  update: Record<string, unknown>,
  input: unknown,
  title: string,
): string | undefined {
  // ACP `locations: [{ path: "..." }]`
  if (Array.isArray(update.locations)) {
    for (const loc of update.locations) {
      if (typeof loc === "object" && loc !== null) {
        const p = asString((loc as Record<string, unknown>).path);
        if (p) return p;
      }
    }
  }

  if (typeof input === "object" && input !== null) {
    const rec = input as Record<string, unknown>;
    const candidate =
      asString(rec.path) ??
      asString(rec.file_path) ??
      asString(rec.filePath) ??
      asString(rec.target_file) ??
      asString(rec.filename) ??
      asString(rec.file);
    if (candidate) return candidate;
  }

  // Heuristic fallback for titles like "Edit src/auth.ts" or "Read package.json"
  const match = title.match(
    /(?:^|\s)([\w@.-]+(?:\/[\w@.-]+)+\.[a-zA-Z0-9]+|[\w.-]+\.(?:ts|tsx|js|jsx|mjs|cjs|py|rs|go|json|md|yaml|yml|toml|sql|css|html))(?:\s|$|:)/,
  );
  if (match?.[1]) return match[1];
  return undefined;
}

function classifyToolAction(name: string, kind?: string): "read" | "edit" | "other" {
  const k = (kind ?? "").toLowerCase();
  const n = name.toLowerCase();
  if (
    k === "edit" ||
    k === "write" ||
    k === "delete" ||
    /edit|write|patch|replace|apply_diff|create_file|str_replace|modify|delete|remove/.test(n)
  ) {
    return "edit";
  }
  if (
    k === "read" ||
    k === "search" ||
    /read|view|grep|search|glob|find|list|inspect|cat/.test(n)
  ) {
    return "read";
  }
  return "other";
}

function extractPlanTasks(raw: unknown): PlanTask[] {
  if (!raw) return [];
  let list: unknown[] = [];
  if (Array.isArray(raw)) {
    list = raw;
  } else if (typeof raw === "object" && raw !== null) {
    const rec = raw as Record<string, unknown>;
    const arr = rec.entries ?? rec.tasks ?? rec.items ?? rec.steps ?? rec.todos;
    if (Array.isArray(arr)) list = arr;
  }

  const tasks: PlanTask[] = [];
  for (let i = 0; i < list.length; i++) {
    const item = list[i];
    if (typeof item === "string") {
      tasks.push({ id: `task-${i + 1}`, title: item, status: "unknown" });
      continue;
    }
    if (typeof item === "object" && item !== null) {
      const rec = item as Record<string, unknown>;
      const title =
        asString(rec.content) ??
        asString(rec.title) ??
        asString(rec.description) ??
        asString(rec.text) ??
        asString(rec.step) ??
        `Task ${i + 1}`;
      tasks.push({
        id: asString(rec.id) ?? `task-${i + 1}`,
        title,
        status: normalizePlanStatus(rec.status ?? rec.state),
        priority: asString(rec.priority),
      });
    }
  }
  return tasks;
}

function parseSignals(raw: Record<string, unknown> | undefined): SessionSignals {
  if (!raw) {
    return {
      inputTokens: 0,
      outputTokens: 0,
      cachedTokens: 0,
      reasoningTokens: 0,
      totalTokens: 0,
      turnCount: 0,
      toolCallCount: 0,
    };
  }

  const usage =
    typeof raw.usage === "object" && raw.usage !== null
      ? (raw.usage as Record<string, unknown>)
      : typeof raw.tokens === "object" && raw.tokens !== null
        ? (raw.tokens as Record<string, unknown>)
        : raw;

  const inputTokens =
    asNumber(usage.input_tokens) ??
    asNumber(usage.inputTokens) ??
    asNumber(usage.prompt_tokens) ??
    asNumber(raw.input_tokens) ??
    asNumber(raw.inputTokens) ??
    0;

  const outputTokens =
    asNumber(usage.output_tokens) ??
    asNumber(usage.outputTokens) ??
    asNumber(usage.completion_tokens) ??
    asNumber(raw.output_tokens) ??
    asNumber(raw.outputTokens) ??
    0;

  const cachedTokens =
    asNumber(usage.cached_tokens) ??
    asNumber(usage.cachedTokens) ??
    asNumber(usage.cache_read_tokens) ??
    asNumber(raw.cached_tokens) ??
    0;

  const reasoningTokens =
    asNumber(usage.reasoning_tokens) ??
    asNumber(usage.reasoningTokens) ??
    asNumber(raw.reasoning_tokens) ??
    0;

  const totalTokens =
    asNumber(usage.total_tokens) ??
    asNumber(usage.totalTokens) ??
    asNumber(raw.total_tokens) ??
    asNumber(raw.totalTokens) ??
    inputTokens + outputTokens;

  const turnCount =
    asNumber(raw.turn_count) ??
    asNumber(raw.turnCount) ??
    asNumber(raw.turns) ??
    0;

  const toolCallCount =
    asNumber(raw.tool_call_count) ??
    asNumber(raw.toolCallCount) ??
    asNumber(raw.tool_calls) ??
    asNumber(raw.toolCalls) ??
    0;

  const estimatedCostUsd =
    asNumber(raw.estimated_cost_usd) ??
    asNumber(raw.cost_usd) ??
    asNumber(raw.costUsd);

  return {
    inputTokens,
    outputTokens,
    cachedTokens,
    reasoningTokens,
    totalTokens,
    turnCount,
    toolCallCount,
    estimatedCostUsd,
    raw,
  };
}

/**
 * Unwrap an `updates.jsonl` line into its inner ACP update payload and timestamp.
 * Handles JSON-RPC envelopes (`{ jsonrpc, method: "session/update", params: { update } }`),
 * `{ timestamp, update }`, and flat update objects (`{ sessionUpdate | kind | type }`).
 */
function unwrapAcpRecord(record: Record<string, unknown>): {
  update: Record<string, unknown>;
  updateType: string;
  timestamp?: string;
} {
  let timestamp =
    normalizeTimestamp(record.timestamp) ??
    normalizeTimestamp(record.ts) ??
    normalizeTimestamp(record.created_at) ??
    normalizeTimestamp(record.time);

  let update: Record<string, unknown> = record;

  if (typeof record.params === "object" && record.params !== null) {
    const params = record.params as Record<string, unknown>;
    timestamp = timestamp ?? normalizeTimestamp(params.timestamp ?? params.ts);
    if (typeof params.update === "object" && params.update !== null) {
      update = params.update as Record<string, unknown>;
    } else {
      update = params;
    }
  } else if (typeof record.update === "object" && record.update !== null) {
    update = record.update as Record<string, unknown>;
  }

  timestamp = timestamp ?? normalizeTimestamp(update.timestamp ?? update.ts);

  const updateType =
    asString(update.sessionUpdate) ??
    asString(update.kind) ??
    asString(update.type) ??
    asString(record.method) ??
    "unknown";

  return { update, updateType, timestamp };
}

export function parseSessionDir(
  sessionDir: string,
  encodedCwd: string,
  cwd: string,
): ParsedSession {
  const sessionId = path.basename(sessionDir);

  const summaryPath = path.join(sessionDir, "summary.json");
  const signalsPath = path.join(sessionDir, "signals.json");
  const updatesPath = path.join(sessionDir, "updates.jsonl");
  const chatHistoryPath = path.join(sessionDir, "chat_history.jsonl");
  const planPath = path.join(sessionDir, "plan.json");
  const rewindPath = path.join(sessionDir, "rewind_points.jsonl");

  const filesPresent = {
    summary: fs.existsSync(summaryPath),
    signals: fs.existsSync(signalsPath),
    updates: fs.existsSync(updatesPath),
    chatHistory: fs.existsSync(chatHistoryPath),
    plan: fs.existsSync(planPath),
    rewindPoints: fs.existsSync(rewindPath),
  };

  const summaryRaw = readJsonSafe(summaryPath);
  const signalsRaw = readJsonSafe(signalsPath);
  const planRaw = readJsonAnySafe(planPath);
  const updatesRes = readJsonlSafe(updatesPath);
  const rewindRes = readJsonlSafe(rewindPath);

  const signals = parseSignals(signalsRaw);

  // Parse rewind points
  const rewindPoints: RewindPoint[] = rewindRes.records.map((rec, idx) => {
    const d = rec.data;
    const files = Array.isArray(d.files)
      ? d.files.filter((f): f is string => typeof f === "string")
      : undefined;
    return {
      id: asString(d.id) ?? asString(d.checkpoint_id) ?? `rewind-${idx + 1}`,
      index: idx,
      timestamp: normalizeTimestamp(d.timestamp ?? d.ts ?? d.created_at),
      label:
        asString(d.label) ??
        asString(d.reason) ??
        asString(d.description) ??
        asString(d.message) ??
        `Rewind checkpoint #${idx + 1}`,
      turn: asNumber(d.turn) ?? asNumber(d.turn_index),
      files,
      gitRef: asString(d.git_ref) ?? asString(d.commit) ?? asString(d.snapshot_id),
      raw: d,
    };
  });

  // Parse timeline & tool calls from updates.jsonl
  const timeline: TimelineEvent[] = [];
  const toolCalls: ToolCallRecord[] = [];
  const toolById = new Map<string, ToolCallRecord>();
  let latestPlanFromStream: PlanTask[] = [];
  let syntheticToolSeq = 0;

  const pushOrCoalesceChunk = (
    kind: "user_message" | "agent_thought" | "agent_message",
    text: string,
    line: number,
    timestamp: string | undefined,
    rawType: string,
  ) => {
    const prev = timeline[timeline.length - 1];
    if (prev && prev.kind === kind) {
      prev.text = (prev.text ?? "") + text;
      if (!prev.timestamp && timestamp) prev.timestamp = timestamp;
      return;
    }
    const labelMap = {
      user_message: "User Prompt",
      agent_thought: "Agent Reasoning",
      agent_message: "Agent Response",
    };
    timeline.push({
      index: timeline.length,
      line,
      timestamp,
      kind,
      title: labelMap[kind],
      text,
      rawType,
    });
  };

  for (const { line, data } of updatesRes.records) {
    const { update, updateType, timestamp } = unwrapAcpRecord(data);
    const t = updateType.toLowerCase();

    if (t === "user_message_chunk" || t === "user_message" || t === "user") {
      const text = extractTextContent(update.content ?? update.text ?? update.message);
      if (text) pushOrCoalesceChunk("user_message", text, line, timestamp, updateType);
      continue;
    }

    if (
      t === "agent_thought_chunk" ||
      t === "thought_chunk" ||
      t === "thinking" ||
      t === "reasoning"
    ) {
      const text = extractTextContent(update.content ?? update.text ?? update.thought);
      if (text) pushOrCoalesceChunk("agent_thought", text, line, timestamp, updateType);
      continue;
    }

    if (t === "agent_message_chunk" || t === "agent_message" || t === "assistant") {
      const text = extractTextContent(update.content ?? update.text ?? update.message);
      if (text) pushOrCoalesceChunk("agent_message", text, line, timestamp, updateType);
      continue;
    }

    if (t === "tool_call") {
      syntheticToolSeq++;
      const toolCallId =
        asString(update.toolCallId) ??
        asString(update.tool_call_id) ??
        asString(update.id) ??
        `tc_${syntheticToolSeq}`;
      const title =
        asString(update.title) ??
        asString(update.name) ??
        asString(update.tool) ??
        "tool_call";
      const name =
        asString(update.toolName) ??
        asString(update.name) ??
        asString(update.tool) ??
        title.split(/\s+/)[0] ??
        "tool";
      const kind = asString(update.toolKind) ?? asString(update.category);
      const input = update.rawInput ?? update.input ?? update.arguments ?? update.args;
      const status = normalizeToolStatus(update.status ?? "pending");
      const filePath = extractFilePath(update, input, title);

      const record: ToolCallRecord = {
        toolCallId,
        name,
        title,
        kind,
        status,
        startedAt: timestamp,
        input,
        output: extractTextContent(update.rawOutput ?? update.output ?? update.result) || undefined,
        error: asString(update.error),
        filePath,
        lineStart: line,
        lineEnd: line,
        updateCount: 1,
      };
      toolById.set(toolCallId, record);
      toolCalls.push(record);

      timeline.push({
        index: timeline.length,
        line,
        timestamp,
        kind: "tool_call",
        title: `${name}: ${title}`,
        toolCall: record,
        rawType: updateType,
      });
      continue;
    }

    if (t === "tool_call_update") {
      const toolCallId =
        asString(update.toolCallId) ??
        asString(update.tool_call_id) ??
        asString(update.id);
      const existing = toolCallId ? toolById.get(toolCallId) : undefined;
      const newStatus = normalizeToolStatus(update.status);
      const outputText = extractTextContent(
        update.rawOutput ?? update.output ?? update.result ?? update.content,
      );
      const errText =
        asString(update.error) ??
        (typeof update.error === "object" && update.error !== null
          ? extractTextContent(update.error)
          : undefined);

      if (existing) {
        if (newStatus !== "unknown") existing.status = newStatus;
        if (outputText) {
          existing.output = existing.output
            ? `${existing.output}\n${outputText}`
            : outputText;
        }
        if (errText) existing.error = errText;
        if (asString(update.title)) existing.title = asString(update.title)!;
        if (!existing.filePath) {
          existing.filePath = extractFilePath(
            update,
            update.rawInput ?? update.input,
            existing.title,
          );
        }
        existing.lineEnd = line;
        existing.updateCount++;
        if (
          timestamp &&
          (newStatus === "completed" ||
            newStatus === "failed" ||
            newStatus === "cancelled")
        ) {
          existing.endedAt = timestamp;
          if (existing.startedAt) {
            const diff = Date.parse(timestamp) - Date.parse(existing.startedAt);
            if (Number.isFinite(diff) && diff >= 0) existing.durationMs = diff;
          }
        }
        if (asNumber(update.durationMs ?? update.duration_ms) !== undefined) {
          existing.durationMs = asNumber(update.durationMs ?? update.duration_ms);
        }
      } else {
        // Orphaned tool_call_update (e.g. truncated stream head)
        syntheticToolSeq++;
        const id = toolCallId ?? `tc_orphan_${syntheticToolSeq}`;
        const title = asString(update.title) ?? `Tool update (${id})`;
        const name = asString(update.name) ?? asString(update.toolName) ?? "tool";
        const record: ToolCallRecord = {
          toolCallId: id,
          name,
          title,
          status: newStatus,
          startedAt: timestamp,
          endedAt: timestamp,
          durationMs: asNumber(update.durationMs ?? update.duration_ms),
          output: outputText || undefined,
          error: errText,
          filePath: extractFilePath(update, update.rawInput ?? update.input, title),
          lineStart: line,
          lineEnd: line,
          updateCount: 1,
        };
        toolById.set(id, record);
        toolCalls.push(record);
        timeline.push({
          index: timeline.length,
          line,
          timestamp,
          kind: "tool_call",
          title: `${name}: ${title}`,
          toolCall: record,
          rawType: updateType,
        });
      }
      continue;
    }

    if (t === "plan" || t === "plan_update") {
      const tasks = extractPlanTasks(update);
      if (tasks.length > 0) {
        latestPlanFromStream = tasks;
        const doneCount = tasks.filter((x) => x.status === "completed").length;
        timeline.push({
          index: timeline.length,
          line,
          timestamp,
          kind: "plan_update",
          title: `Plan updated (${doneCount}/${tasks.length} done)`,
          planTasks: tasks,
          rawType: updateType,
        });
      }
      continue;
    }

    if (
      t === "current_mode_update" ||
      t === "session_info_update" ||
      t === "available_commands_update" ||
      t === "system"
    ) {
      const detail =
        asString(update.currentModeId) ??
        asString(update.mode) ??
        asString(update.title) ??
        asString(update.message) ??
        updateType;
      timeline.push({
        index: timeline.length,
        line,
        timestamp,
        kind: "system",
        title: `System: ${detail}`,
        text: JSON.stringify(update),
        rawType: updateType,
      });
      continue;
    }

    // Fallback for unknown ACP events (preserve without crashing)
    timeline.push({
      index: timeline.length,
      line,
      timestamp,
      kind: "unknown",
      title: `Event: ${updateType}`,
      text: extractTextContent(update) || JSON.stringify(update).slice(0, 400),
      rawType: updateType,
    });
  }

  // Fallback to chat_history.jsonl if updates.jsonl yielded nothing
  let rawLineCount = updatesRes.rawLineCount + rewindRes.rawLineCount;
  let malformedLineCount =
    updatesRes.malformedLineCount + rewindRes.malformedLineCount;

  if (timeline.length === 0 && filesPresent.chatHistory) {
    const chatRes = readJsonlSafe(chatHistoryPath);
    rawLineCount += chatRes.rawLineCount;
    malformedLineCount += chatRes.malformedLineCount;
    for (const { line, data } of chatRes.records) {
      const role = (asString(data.role) ?? "").toLowerCase();
      const text = extractTextContent(data.content ?? data.text ?? data.message);
      if (!text) continue;
      const kind =
        role === "user"
          ? "user_message"
          : role === "assistant"
            ? "agent_message"
            : "system";
      timeline.push({
        index: timeline.length,
        line,
        timestamp: normalizeTimestamp(data.timestamp ?? data.ts),
        kind,
        title: role === "user" ? "User Prompt" : role === "assistant" ? "Agent Response" : `Role: ${role}`,
        text,
        rawType: `chat_history:${role || "unknown"}`,
      });
    }
  }

  // Merge rewind points into timeline sorted by timestamp if available
  for (const rp of rewindPoints) {
    const ev: TimelineEvent = {
      index: timeline.length,
      line: rp.index + 1,
      timestamp: rp.timestamp,
      kind: "rewind",
      title: `Rewind: ${rp.label}`,
      text: rp.files?.length ? `Files: ${rp.files.join(", ")}` : undefined,
      rewindPoint: rp,
      rawType: "rewind_point",
    };

    if (rp.timestamp) {
      const rpMs = Date.parse(rp.timestamp);
      const insertAt = timeline.findIndex(
        (e) => e.timestamp && Date.parse(e.timestamp) > rpMs,
      );
      if (insertAt >= 0) {
        timeline.splice(insertAt, 0, ev);
      } else {
        timeline.push(ev);
      }
    } else {
      timeline.push(ev);
    }
  }

  // Re-index timeline sequentially
  for (let i = 0; i < timeline.length; i++) {
    timeline[i]!.index = i;
  }

  // Resolve final plan (prefer plan.json if present, fallback to stream)
  const planFromFile = extractPlanTasks(planRaw);
  const plan = planFromFile.length > 0 ? planFromFile : latestPlanFromStream;

  // Build metadata
  const timestamps = timeline
    .map((e) => (e.timestamp ? Date.parse(e.timestamp) : NaN))
    .filter((ms) => Number.isFinite(ms));

  const firstTs =
    normalizeTimestamp(summaryRaw?.created_at ?? summaryRaw?.createdAt) ??
    (timestamps.length > 0 ? new Date(Math.min(...timestamps)).toISOString() : undefined);
  const lastTs =
    normalizeTimestamp(summaryRaw?.updated_at ?? summaryRaw?.updatedAt) ??
    (timestamps.length > 0 ? new Date(Math.max(...timestamps)).toISOString() : undefined);

  const firstUserMsg = timeline.find((e) => e.kind === "user_message")?.text;
  const fallbackTitle = firstUserMsg
    ? firstUserMsg.replace(/\s+/g, " ").trim().slice(0, 72)
    : sessionId;

  const meta: SessionSummaryMeta = {
    sessionId,
    title:
      asString(summaryRaw?.title) ??
      asString(summaryRaw?.name) ??
      asString(summaryRaw?.summary) ??
      fallbackTitle,
    summary: asString(summaryRaw?.summary),
    model:
      asString(summaryRaw?.model) ??
      asString(summaryRaw?.model_id) ??
      asString(summaryRaw?.modelId) ??
      asString(signalsRaw?.model) ??
      "unknown",
    reasoningEffort:
      asString(summaryRaw?.reasoning_effort) ?? asString(summaryRaw?.reasoningEffort),
    createdAt: firstTs,
    updatedAt: lastTs,
    messageCount:
      asNumber(summaryRaw?.message_count) ??
      asNumber(summaryRaw?.messageCount) ??
      timeline.filter((e) => e.kind === "user_message" || e.kind === "agent_message").length,
    parentSessionId:
      asString(summaryRaw?.parent_session_id) ??
      asString(summaryRaw?.parentSessionId) ??
      asString(summaryRaw?.forked_from),
    cwd,
    encodedCwd,
    sessionDir,
    raw: summaryRaw,
  };

  // Compute tool stats & file stats
  const toolStatMap = new Map<string, ToolStat>();
  const fileStatMap = new Map<string, FileTouchStat>();

  for (const ev of timeline) {
    if (!ev.toolCall) continue;
    const tc = ev.toolCall;

    let ts = toolStatMap.get(tc.name);
    if (!ts) {
      ts = {
        name: tc.name,
        count: 0,
        succeeded: 0,
        failed: 0,
        pending: 0,
        avgDurationMs: 0,
        maxDurationMs: 0,
        totalDurationMs: 0,
      };
      toolStatMap.set(tc.name, ts);
    }
    ts.count++;
    if (tc.status === "completed") ts.succeeded++;
    else if (tc.status === "failed") ts.failed++;
    else if (tc.status === "pending" || tc.status === "in_progress") ts.pending++;

    if (tc.durationMs !== undefined && tc.durationMs >= 0) {
      ts.totalDurationMs += tc.durationMs;
      if (tc.durationMs > ts.maxDurationMs) ts.maxDurationMs = tc.durationMs;
    }

    if (tc.filePath) {
      let fsRec = fileStatMap.get(tc.filePath);
      if (!fsRec) {
        fsRec = {
          path: tc.filePath,
          reads: 0,
          edits: 0,
          other: 0,
          total: 0,
          failures: 0,
          eventIndices: [],
        };
        fileStatMap.set(tc.filePath, fsRec);
      }
      const action = classifyToolAction(tc.name, tc.kind);
      if (action === "edit") fsRec.edits++;
      else if (action === "read") fsRec.reads++;
      else fsRec.other++;
      fsRec.total++;
      if (tc.status === "failed") fsRec.failures++;
      fsRec.eventIndices.push(ev.index);
    }
  }

  const toolStats = Array.from(toolStatMap.values())
    .map((s) => ({
      ...s,
      avgDurationMs: s.count > 0 ? Math.round(s.totalDurationMs / s.count) : 0,
    }))
    .sort((a, b) => b.count - a.count);

  const fileStats = Array.from(fileStatMap.values()).sort(
    (a, b) => b.edits - a.edits || b.total - a.total,
  );

  // Compute longest gap between consecutive timestamped events
  let longestGapMs = 0;
  let prevMs: number | undefined;
  for (const ev of timeline) {
    if (!ev.timestamp) continue;
    const ms = Date.parse(ev.timestamp);
    if (!Number.isFinite(ms)) continue;
    if (prevMs !== undefined && ms >= prevMs) {
      const gap = ms - prevMs;
      if (gap > longestGapMs) longestGapMs = gap;
    }
    prevMs = ms;
  }

  const durationMs =
    firstTs && lastTs ? Math.max(0, Date.parse(lastTs) - Date.parse(firstTs)) : 0;

  const toolCallsFailed = toolCalls.filter((t) => t.status === "failed").length;
  const toolCallsPending = toolCalls.filter(
    (t) => t.status === "pending" || t.status === "in_progress",
  ).length;

  const userTurns = timeline.filter((e) => e.kind === "user_message").length;
  const agentTurns = timeline.filter((e) => e.kind === "agent_message").length;
  if (signals.turnCount === 0) signals.turnCount = userTurns;
  if (signals.toolCallCount === 0) signals.toolCallCount = toolCalls.length;

  const metrics: SessionMetrics = {
    durationMs,
    eventCount: timeline.length,
    rawLineCount,
    malformedLineCount,
    userTurns,
    agentTurns,
    thoughtBlocks: timeline.filter((e) => e.kind === "agent_thought").length,
    toolCallsTotal: toolCalls.length,
    toolCallsFailed,
    toolCallsPending,
    toolFailureRate: toolCalls.length > 0 ? toolCallsFailed / toolCalls.length : 0,
    rewindCount: rewindPoints.length,
    planCompleted: plan.filter((p) => p.status === "completed").length,
    planTotal: plan.length,
    longestGapMs,
    toolStats,
    fileStats,
  };

  const doctor = analyzeSession({
    timeline,
    toolCalls,
    plan,
    rewindPoints,
    signals,
    metrics,
  });

  return {
    id: sessionId,
    meta,
    signals,
    plan,
    rewindPoints,
    timeline,
    toolCalls,
    metrics,
    doctor,
    filesPresent,
  };
}

function isSessionDirectory(dirPath: string): boolean {
  const markers = [
    "updates.jsonl",
    "summary.json",
    "chat_history.jsonl",
    "signals.json",
    "plan.json",
  ];
  return markers.some((m) => fs.existsSync(path.join(dirPath, m)));
}

/**
 * Discover and parse all Grok Build sessions under `sessionsRoot`.
 * Supports standard layout (`<root>/<encoded-cwd>/<session-id>/`) as well as
 * flat direct session folders (`<root>/<session-id>/`).
 */
export function loadAllSessions(sessionsRoot: string): ParsedSession[] {
  if (!fs.existsSync(sessionsRoot) || !fs.statSync(sessionsRoot).isDirectory()) {
    return [];
  }

  const sessions: ParsedSession[] = [];
  const entries = fs.readdirSync(sessionsRoot, { withFileTypes: true });

  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const firstLevelPath = path.join(sessionsRoot, entry.name);

    // Case 1: Flat session directory directly under root
    if (isSessionDirectory(firstLevelPath)) {
      sessions.push(parseSessionDir(firstLevelPath, ".", sessionsRoot));
      continue;
    }

    // Case 2: Standard Grok Build layout `<encoded-cwd>/<session-id>/`
    const cwd = decodeWorkspaceDir(firstLevelPath, entry.name);
    let subEntries: fs.Dirent[];
    try {
      subEntries = fs.readdirSync(firstLevelPath, { withFileTypes: true });
    } catch {
      continue;
    }

    for (const sub of subEntries) {
      if (!sub.isDirectory()) continue;
      const sessionDir = path.join(firstLevelPath, sub.name);
      if (isSessionDirectory(sessionDir)) {
        sessions.push(parseSessionDir(sessionDir, entry.name, cwd));
      }
    }
  }

  // Sort newest first by updatedAt / createdAt
  sessions.sort((a, b) => {
    const aMs = Date.parse(a.meta.updatedAt ?? a.meta.createdAt ?? "") || 0;
    const bMs = Date.parse(b.meta.updatedAt ?? b.meta.createdAt ?? "") || 0;
    return bMs - aMs || a.id.localeCompare(b.id);
  });

  return sessions;
}

export function findSessionById(
  sessionsRoot: string,
  idOrLatest: string,
): ParsedSession | undefined {
  const all = loadAllSessions(sessionsRoot);
  if (all.length === 0) return undefined;
  if (idOrLatest === "latest") return all[0];

  const exact = all.find((s) => s.id === idOrLatest);
  if (exact) return exact;

  // Prefix match convenience (like git commit SHAs)
  const prefixMatches = all.filter((s) => s.id.startsWith(idOrLatest));
  if (prefixMatches.length === 1) return prefixMatches[0];
  return undefined;
}

export function toSessionListItem(s: ParsedSession): SessionListItem {
  return {
    id: s.id,
    title: s.meta.title,
    model: s.meta.model,
    cwd: s.meta.cwd,
    encodedCwd: s.meta.encodedCwd,
    createdAt: s.meta.createdAt,
    updatedAt: s.meta.updatedAt,
    parentSessionId: s.meta.parentSessionId,
    totalTokens: s.signals.totalTokens,
    toolCallsTotal: s.metrics.toolCallsTotal,
    toolCallsFailed: s.metrics.toolCallsFailed,
    rewindCount: s.metrics.rewindCount,
    healthScore: s.doctor.score,
    healthGrade: s.doctor.grade,
    healthStatus: s.doctor.status,
    errorCount: s.doctor.findings.filter((f) => f.severity === "error").length,
    warnCount: s.doctor.findings.filter((f) => f.severity === "warn").length,
  };
}
