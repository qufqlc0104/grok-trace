import fs from "node:fs";
import http from "node:http";
import {
  computeWorkspaceStats,
  diffSessions,
  formatSuggestedRulesMarkdown,
  suggestGrokMdRules,
} from "./analytics.js";
import { exportMarkdownReport, exportSelfContainedHtml } from "./exporter.js";
import { findSessionById, loadAllSessions, toSessionListItem } from "./parser.js";
import { renderDashboardHtml } from "./ui.js";
import { diagnoseWithXai } from "./xai.js";

export interface ServerOptions {
  sessionsRoot: string;
  host?: string;
  port?: number;
  xaiModel?: string;
}

export interface RunningServer {
  server: http.Server;
  host: string;
  port: number;
  url: string;
  close: () => Promise<void>;
}

function sendJson(res: http.ServerResponse, status: number, payload: unknown): void {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
  });
  res.end(body);
}

function isSafeSessionId(id: string): boolean {
  return (
    id.length > 0 &&
    id.length <= 200 &&
    !id.includes("..") &&
    !id.includes("/") &&
    !id.includes("\\") &&
    !id.includes("\0")
  );
}

export async function startServer(options: ServerOptions): Promise<RunningServer> {
  const host = options.host ?? "127.0.0.1";
  const requestedPort = options.port ?? 4318;
  const { sessionsRoot } = options;

  const sseClients = new Set<http.ServerResponse>();
  let fsWatcher: fs.FSWatcher | undefined;
  let debounceTimer: NodeJS.Timeout | undefined;

  const broadcastChange = () => {
    const payload = `data: ${JSON.stringify({
      type: "sessions_changed",
      timestamp: new Date().toISOString(),
    })}\n\n`;
    for (const client of sseClients) {
      try {
        client.write(payload);
      } catch {
        sseClients.delete(client);
      }
    }
  };

  const attachWatcher = () => {
    if (fsWatcher || !fs.existsSync(sessionsRoot)) return;
    try {
      fsWatcher = fs.watch(
        sessionsRoot,
        { recursive: true },
        () => {
          if (debounceTimer) clearTimeout(debounceTimer);
          debounceTimer = setTimeout(broadcastChange, 250);
        },
      );
      fsWatcher.on("error", () => {
        fsWatcher?.close();
        fsWatcher = undefined;
      });
    } catch {
      // Fallback gracefully on platforms where recursive watch is unavailable
    }
  };

  attachWatcher();

  const heartbeat = setInterval(() => {
    if (!fsWatcher) attachWatcher();
    for (const client of sseClients) {
      try {
        client.write(": ping\n\n");
      } catch {
        sseClients.delete(client);
      }
    }
  }, 25_000);
  heartbeat.unref();

  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url ?? "/", `http://${req.headers.host ?? "localhost"}`);
      const pathname = url.pathname;
      const method = (req.method ?? "GET").toUpperCase();

      if (method === "GET" && (pathname === "/" || pathname === "/index.html")) {
        res.writeHead(200, {
          "Content-Type": "text/html; charset=utf-8",
          "Cache-Control": "no-store",
        });
        res.end(renderDashboardHtml());
        return;
      }

      if (method === "GET" && pathname === "/api/health") {
        const sessions = loadAllSessions(sessionsRoot);
        sendJson(res, 200, {
          ok: true,
          sessionsRoot,
          count: sessions.length,
          xaiConfigured: Boolean(process.env.XAI_API_KEY),
        });
        return;
      }

      if (method === "GET" && pathname === "/api/events") {
        res.writeHead(200, {
          "Content-Type": "text/event-stream; charset=utf-8",
          "Cache-Control": "no-cache, no-transform",
          Connection: "keep-alive",
        });
        res.write(
          `data: ${JSON.stringify({ type: "connected", timestamp: new Date().toISOString() })}\n\n`,
        );
        sseClients.add(res);
        req.on("close", () => {
          sseClients.delete(res);
        });
        return;
      }

      if (method === "GET" && pathname === "/api/sessions") {
        const sessions = loadAllSessions(sessionsRoot).map(toSessionListItem);
        sendJson(res, 200, {
          sessionsRoot,
          xaiConfigured: Boolean(process.env.XAI_API_KEY),
          sessions,
        });
        return;
      }

      if (method === "GET" && pathname === "/api/stats") {
        const stats = computeWorkspaceStats(loadAllSessions(sessionsRoot));
        sendJson(res, 200, stats);
        return;
      }

      if (method === "GET" && pathname === "/api/rules") {
        const rules = suggestGrokMdRules(loadAllSessions(sessionsRoot));
        sendJson(res, 200, {
          rules,
          markdown: formatSuggestedRulesMarkdown(rules),
        });
        return;
      }

      if (method === "GET" && pathname === "/api/diff") {
        const baseId = url.searchParams.get("base") ?? "";
        const targetId = url.searchParams.get("target") ?? "";
        if (!isSafeSessionId(baseId) || !isSafeSessionId(targetId)) {
          sendJson(res, 400, { error: "Both valid `base` and `target` session IDs are required." });
          return;
        }
        const baseSession = findSessionById(sessionsRoot, baseId);
        const targetSession = findSessionById(sessionsRoot, targetId);
        if (!baseSession) {
          sendJson(res, 404, { error: `Base session not found: ${baseId}` });
          return;
        }
        if (!targetSession) {
          sendJson(res, 404, { error: `Target session not found: ${targetId}` });
          return;
        }
        sendJson(res, 200, diffSessions(baseSession, targetSession));
        return;
      }

      // Match /api/sessions/:id/export
      const exportMatch = pathname.match(/^\/api\/sessions\/([^/]+)\/export$/);
      if (method === "GET" && exportMatch?.[1]) {
        const id = decodeURIComponent(exportMatch[1]);
        if (!isSafeSessionId(id)) {
          sendJson(res, 400, { error: "Invalid session ID" });
          return;
        }
        const session = findSessionById(sessionsRoot, id);
        if (!session) {
          sendJson(res, 404, { error: `Session not found: ${id}` });
          return;
        }
        const format = (url.searchParams.get("format") ?? "html").toLowerCase();
        if (format === "md" || format === "markdown") {
          const md = exportMarkdownReport(session);
          res.writeHead(200, {
            "Content-Type": "text/markdown; charset=utf-8",
            "Content-Disposition": `inline; filename="${session.id}.md"`,
          });
          res.end(md);
          return;
        }
        if (format === "json") {
          sendJson(res, 200, session);
          return;
        }
        const html = exportSelfContainedHtml(session);
        res.writeHead(200, {
          "Content-Type": "text/html; charset=utf-8",
          "Content-Disposition": `inline; filename="${session.id}.trace.html"`,
        });
        res.end(html);
        return;
      }

      // Match /api/sessions/:id/diagnose
      const diagMatch = pathname.match(/^\/api\/sessions\/([^/]+)\/diagnose$/);
      if (method === "POST" && diagMatch?.[1]) {
        const id = decodeURIComponent(diagMatch[1]);
        if (!isSafeSessionId(id)) {
          sendJson(res, 400, { error: "Invalid session ID" });
          return;
        }
        const session = findSessionById(sessionsRoot, id);
        if (!session) {
          sendJson(res, 404, { error: `Session not found: ${id}` });
          return;
        }
        try {
          const result = await diagnoseWithXai(session, {
            model: options.xaiModel,
          });
          sendJson(res, 200, result);
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          const code = msg.includes("XAI_API_KEY is not set") ? 400 : 502;
          sendJson(res, code, { error: msg });
        }
        return;
      }

      // Match /api/sessions/:id
      const sessionMatch = pathname.match(/^\/api\/sessions\/([^/]+)$/);
      if (method === "GET" && sessionMatch?.[1]) {
        const id = decodeURIComponent(sessionMatch[1]);
        if (!isSafeSessionId(id)) {
          sendJson(res, 400, { error: "Invalid session ID" });
          return;
        }
        const session = findSessionById(sessionsRoot, id);
        if (!session) {
          sendJson(res, 404, { error: `Session not found: ${id}` });
          return;
        }
        sendJson(res, 200, session);
        return;
      }

      sendJson(res, 404, { error: "Not found" });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      sendJson(res, 500, { error: msg });
    }
  });

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(requestedPort, host, () => {
      server.off("error", reject);
      resolve();
    });
  });

  const addr = server.address();
  const actualPort = typeof addr === "object" && addr ? addr.port : requestedPort;
  const url = `http://${host}:${actualPort}`;

  const close = async (): Promise<void> => {
    clearInterval(heartbeat);
    if (debounceTimer) clearTimeout(debounceTimer);
    fsWatcher?.close();
    for (const client of sseClients) {
      try {
        client.end();
      } catch {
        // ignore
      }
    }
    sseClients.clear();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  };

  return { server, host, port: actualPort, url, close };
}
