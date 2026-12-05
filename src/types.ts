export type TimelineEventKind =
  | "user_message"
  | "agent_thought"
  | "agent_message"
  | "tool_call"
  | "plan_update"
  | "rewind"
  | "system"
  | "unknown";

export type ToolStatus =
  | "pending"
  | "in_progress"
  | "completed"
  | "failed"
  | "cancelled"
  | "unknown";

export type DiagnosticSeverity = "error" | "warn" | "info";

export interface SessionSummaryMeta {
  sessionId: string;
  title: string;
  summary?: string;
  model: string;
  reasoningEffort?: string;
  createdAt?: string;
  updatedAt?: string;
  messageCount?: number;
  parentSessionId?: string;
  cwd: string;
  encodedCwd: string;
  sessionDir: string;
  raw?: Record<string, unknown>;
}

export interface SessionSignals {
  inputTokens: number;
  outputTokens: number;
  cachedTokens: number;
  reasoningTokens: number;
  totalTokens: number;
  turnCount: number;
  toolCallCount: number;
  estimatedCostUsd?: number;
  raw?: Record<string, unknown>;
}

export interface PlanTask {
  id: string;
  title: string;
  status: "pending" | "in_progress" | "completed" | "failed" | "skipped" | "unknown";
  priority?: string;
}

export interface RewindPoint {
  id: string;
  index: number;
  timestamp?: string;
  label: string;
  turn?: number;
  files?: string[];
  gitRef?: string;
  raw?: Record<string, unknown>;
}

export interface ToolCallRecord {
  toolCallId: string;
  name: string;
  title: string;
  kind?: string;
  status: ToolStatus;
  startedAt?: string;
  endedAt?: string;
  durationMs?: number;
  input?: unknown;
  output?: string;
  error?: string;
  filePath?: string;
  lineStart: number;
  lineEnd: number;
  updateCount: number;
}

export interface TimelineEvent {
  index: number;
  line: number;
  timestamp?: string;
  kind: TimelineEventKind;
  title: string;
  text?: string;
  toolCall?: ToolCallRecord;
  planTasks?: PlanTask[];
  rewindPoint?: RewindPoint;
  rawType?: string;
}

export interface ToolStat {
  name: string;
  count: number;
  succeeded: number;
  failed: number;
  pending: number;
  avgDurationMs: number;
  maxDurationMs: number;
  totalDurationMs: number;
}

export interface FileTouchStat {
  path: string;
  reads: number;
  edits: number;
  other: number;
  total: number;
  failures: number;
  eventIndices: number[];
}

export interface SessionMetrics {
  durationMs: number;
  eventCount: number;
  rawLineCount: number;
  malformedLineCount: number;
  userTurns: number;
  agentTurns: number;
  thoughtBlocks: number;
  toolCallsTotal: number;
  toolCallsFailed: number;
  toolCallsPending: number;
  toolFailureRate: number;
  rewindCount: number;
  planCompleted: number;
  planTotal: number;
  longestGapMs: number;
  toolStats: ToolStat[];
  fileStats: FileTouchStat[];
}

export interface DiagnosticFinding {
  id: string;
  rule: string;
  severity: DiagnosticSeverity;
  title: string;
  detail: string;
  recommendation: string;
  eventIndices: number[];
  penalty: number;
}

export interface DoctorReport {
  score: number;
  grade: "A" | "B" | "C" | "D" | "F";
  status: "healthy" | "degraded" | "critical";
  findings: DiagnosticFinding[];
  summary: string;
}

export interface ParsedSession {
  id: string;
  meta: SessionSummaryMeta;
  signals: SessionSignals;
  plan: PlanTask[];
  rewindPoints: RewindPoint[];
  timeline: TimelineEvent[];
  toolCalls: ToolCallRecord[];
  metrics: SessionMetrics;
  doctor: DoctorReport;
  filesPresent: {
    summary: boolean;
    signals: boolean;
    updates: boolean;
    chatHistory: boolean;
    plan: boolean;
    rewindPoints: boolean;
  };
}

export interface SessionListItem {
  id: string;
  title: string;
  model: string;
  cwd: string;
  encodedCwd: string;
  createdAt?: string;
  updatedAt?: string;
  parentSessionId?: string;
  totalTokens: number;
  toolCallsTotal: number;
  toolCallsFailed: number;
  rewindCount: number;
  healthScore: number;
  healthGrade: DoctorReport["grade"];
  healthStatus: DoctorReport["status"];
  errorCount: number;
  warnCount: number;
}

export interface XaiDiagnosisResult {
  model: string;
  responseId?: string;
  generatedAt: string;
  rootCause: string;
  recommendations: string[];
  grokMdRules: string[];
  rawMarkdown: string;
}

export interface ToolDiffItem {
  name: string;
  baseCalls: number;
  targetCalls: number;
  baseFailed: number;
  targetFailed: number;
  baseAvgMs: number;
  targetAvgMs: number;
}

export interface SessionDiff {
  base: {
    id: string;
    title: string;
    model: string;
    score: number;
    grade: DoctorReport["grade"];
    status: DoctorReport["status"];
    totalTokens: number;
    toolCallsTotal: number;
    toolCallsFailed: number;
    toolFailureRate: number;
    rewindCount: number;
    durationMs: number;
  };
  target: {
    id: string;
    title: string;
    model: string;
    score: number;
    grade: DoctorReport["grade"];
    status: DoctorReport["status"];
    totalTokens: number;
    toolCallsTotal: number;
    toolCallsFailed: number;
    toolFailureRate: number;
    rewindCount: number;
    durationMs: number;
  };
  deltas: {
    score: number;
    totalTokens: number;
    totalTokensPct: number | null;
    toolCallsTotal: number;
    toolCallsFailed: number;
    toolFailureRatePts: number;
    rewindCount: number;
    durationMs: number;
  };
  resolvedRules: string[];
  introducedRules: string[];
  persistentRules: string[];
  toolDiff: ToolDiffItem[];
  filesOnlyInBase: string[];
  filesOnlyInTarget: string[];
  sharedFiles: string[];
}

export interface ModelAggregateStat {
  model: string;
  sessions: number;
  avgScore: number;
  totalTokens: number;
  avgTokens: number;
  toolCallsTotal: number;
  toolCallsFailed: number;
  toolFailureRate: number;
}

export interface RuleFrequencyStat {
  rule: string;
  severity: DiagnosticSeverity;
  count: number;
  sessionsAffected: number;
}

export interface HotFileStat {
  path: string;
  totalEdits: number;
  totalReads: number;
  totalFailures: number;
  sessionsTouched: number;
}

export interface WorkspaceStats {
  totalSessions: number;
  healthyCount: number;
  degradedCount: number;
  criticalCount: number;
  avgHealthScore: number;
  totalTokens: number;
  totalToolCalls: number;
  totalToolFailures: number;
  overallToolFailureRate: number;
  totalRewinds: number;
  byModel: ModelAggregateStat[];
  topRules: RuleFrequencyStat[];
  hotFiles: HotFileStat[];
  workspaces: Array<{
    cwd: string;
    sessions: number;
    avgScore: number;
    totalTokens: number;
  }>;
}

export interface GuardThresholds {
  maxConsecutiveFailures: number;
  maxRetries: number;
  maxFileEdits: number;
  maxTotalFailures: number;
}

export interface GuardAlert {
  rule: "consecutive-failures" | "retry-loop" | "file-thrashing" | "failure-budget";
  line: number;
  toolName?: string;
  target?: string;
  message: string;
  timestamp: string;
}

export interface GuardSummary {
  linesProcessed: number;
  malformedLines: number;
  toolCallsSeen: number;
  toolFailuresSeen: number;
  tripped: boolean;
  alerts: GuardAlert[];
}

export interface SuggestedGrokRule {
  id: string;
  category: "commands" | "files" | "workflow" | "stability";
  rule: string;
  evidence: string;
  sessionsCount: number;
}


