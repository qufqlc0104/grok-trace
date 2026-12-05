import { redactSecrets } from "./exporter.js";
import type { ParsedSession, XaiDiagnosisResult } from "./types.js";

export interface XaiDiagnoseOptions {
  apiKey?: string;
  model?: string;
  baseUrl?: string;
  fetchFn?: typeof fetch;
}

function buildCompactDigest(session: ParsedSession): string {
  const failedTools = session.toolCalls
    .filter((t) => t.status === "failed" || t.status === "pending" || t.status === "in_progress")
    .slice(0, 15)
    .map((t) => ({
      id: t.toolCallId,
      name: t.name,
      status: t.status,
      title: t.title,
      filePath: t.filePath,
      error: t.error?.slice(0, 240),
    }));

  const payload = {
    sessionId: session.id,
    title: session.meta.title,
    model: session.meta.model,
    cwd: session.meta.cwd,
    tokens: session.signals.totalTokens,
    durationMs: session.metrics.durationMs,
    healthScore: session.doctor.score,
    doctorFindings: session.doctor.findings.map((f) => ({
      rule: f.rule,
      severity: f.severity,
      title: f.title,
      detail: f.detail,
    })),
    toolStats: session.metrics.toolStats,
    topFiles: session.metrics.fileStats.slice(0, 8),
    rewinds: session.rewindPoints.map((r) => ({ label: r.label, files: r.files })),
    failedOrPendingTools: failedTools,
    plan: session.plan,
  };

  return redactSecrets(JSON.stringify(payload, null, 2));
}

function extractResponseText(body: Record<string, unknown>): string {
  if (typeof body.output_text === "string" && body.output_text.trim()) {
    return body.output_text;
  }

  if (Array.isArray(body.output)) {
    const parts: string[] = [];
    for (const item of body.output) {
      if (typeof item !== "object" || item === null) continue;
      const rec = item as Record<string, unknown>;
      if (typeof rec.text === "string") parts.push(rec.text);
      if (Array.isArray(rec.content)) {
        for (const c of rec.content) {
          if (typeof c === "object" && c !== null) {
            const cRec = c as Record<string, unknown>;
            if (typeof cRec.text === "string") parts.push(cRec.text);
          }
        }
      }
    }
    if (parts.length > 0) return parts.join("\n");
  }

  return "";
}

function parseDiagnosisJson(rawText: string): {
  rootCause: string;
  recommendations: string[];
  grokMdRules: string[];
} {
  const cleaned = rawText
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```\s*$/i, "")
    .trim();

  try {
    const parsed = JSON.parse(cleaned) as Record<string, unknown>;
    const rootCause =
      typeof parsed.rootCause === "string"
        ? parsed.rootCause
        : typeof parsed.root_cause === "string"
          ? parsed.root_cause
          : rawText.slice(0, 400);
    const recommendations = Array.isArray(parsed.recommendations)
      ? parsed.recommendations.filter((x): x is string => typeof x === "string")
      : [];
    const grokMdRules = Array.isArray(parsed.grokMdRules)
      ? parsed.grokMdRules.filter((x): x is string => typeof x === "string")
      : Array.isArray(parsed.grok_md_rules)
        ? parsed.grok_md_rules.filter((x): x is string => typeof x === "string")
        : [];
    return { rootCause, recommendations, grokMdRules };
  } catch {
    return {
      rootCause: rawText.trim() || "Unable to parse structured diagnosis output.",
      recommendations: [],
      grokMdRules: [],
    };
  }
}

/**
 * Sends a compact, secret-redacted trace digest to xAI's Responses API
 * (`POST https://api.x.ai/v1/responses`) for an AI post-mortem and GROK.md rules.
 */
export async function diagnoseWithXai(
  session: ParsedSession,
  options: XaiDiagnoseOptions = {},
): Promise<XaiDiagnosisResult> {
  const apiKey = options.apiKey ?? process.env.XAI_API_KEY;
  if (!apiKey) {
    throw new Error(
      "XAI_API_KEY is not set. Export XAI_API_KEY in your environment to run AI post-mortem diagnosis via https://api.x.ai/v1/responses.",
    );
  }

  const model = options.model ?? process.env.GROK_TRACE_MODEL ?? "grok-4.7";
  const baseUrl = (options.baseUrl ?? process.env.XAI_BASE_URL ?? "https://api.x.ai/v1").replace(
    /\/+$/,
    "",
  );
  const fetchFn = options.fetchFn ?? fetch;

  const digest = buildCompactDigest(session);
  const prompt = [
    "You are an expert staff engineer debugging an xai-org/grok-build ACP coding session trace.",
    "Analyze the redacted JSON trace digest below and respond strictly with valid JSON matching this schema:",
    "{",
    '  "rootCause": "Concise 2-3 sentence root cause analysis",',
    '  "recommendations": ["Concrete workflow/code fix #1", "Fix #2", "Fix #3"],',
    '  "grokMdRules": ["One-line guardrail rule to add to GROK.md #1", "Rule #2"]',
    "}",
    "",
    "Trace digest:",
    digest,
  ].join("\n");

  const res = await fetchFn(`${baseUrl}/responses`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model,
      input: prompt,
      temperature: 0.2,
    }),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw new Error(
      `xAI Responses API error (${res.status} ${res.statusText}): ${errText.slice(0, 300)}`,
    );
  }

  const body = (await res.json()) as Record<string, unknown>;
  const rawText = extractResponseText(body);
  const parsed = parseDiagnosisJson(rawText);

  const rawMarkdown = [
    `### Root Cause`,
    parsed.rootCause,
    "",
    ...(parsed.recommendations.length > 0
      ? [
          `### Recommendations`,
          ...parsed.recommendations.map((r) => `- ${r}`),
          "",
        ]
      : []),
    ...(parsed.grokMdRules.length > 0
      ? [
          `### Suggested \`GROK.md\` Guardrails`,
          ...parsed.grokMdRules.map((r) => `- ${r}`),
        ]
      : []),
  ].join("\n");

  return {
    model,
    responseId: typeof body.id === "string" ? body.id : undefined,
    generatedAt: new Date().toISOString(),
    rootCause: parsed.rootCause,
    recommendations: parsed.recommendations,
    grokMdRules: parsed.grokMdRules,
    rawMarkdown,
  };
}
