export function renderDashboardHtml(): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>grok-trace</title>
<style>
  :root {
    --bg: #09090b;
    --surface: #0e1015;
    --hover: #141720;
    --active: #181c26;
    --line: #1e222d;
    --line-strong: #2d3343;
    --text: #f1f3f7;
    --muted: #8a909e;
    --dim: #555b69;
    --ok: #22c55e;
    --warn: #f59e0b;
    --err: #ef4444;
    --mono: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", monospace;
    --sans: -apple-system, BlinkMacSystemFont, "Segoe UI", Inter, Roboto, sans-serif;
  }
  * { box-sizing: border-box; }
  html, body {
    height: 100%; margin: 0; background: var(--bg); color: var(--text);
    font-family: var(--sans); font-size: 13.5px; -webkit-font-smoothing: antialiased;
  }
  button, input, select { font-family: inherit; color: inherit; }

  .shell { display: grid; grid-template-columns: 288px 1fr; height: 100vh; overflow: hidden; }
  @media (max-width: 880px) {
    .shell { grid-template-columns: 1fr; grid-template-rows: 230px 1fr; }
  }

  /* Sidebar */
  .sidebar {
    background: var(--surface);
    border-right: 1px solid var(--line);
    display: flex; flex-direction: column; overflow: hidden;
  }
  .brand {
    height: 48px; padding: 0 14px;
    border-bottom: 1px solid var(--line);
    display: flex; align-items: center; justify-content: space-between; gap: 8px;
  }
  .brand-name {
    font-family: var(--mono); font-size: 13.5px; font-weight: 700; letter-spacing: -0.02em;
  }
  .live {
    display: inline-flex; align-items: center; gap: 6px;
    font-family: var(--mono); font-size: 10.5px; color: var(--muted);
  }
  .dot { width: 6px; height: 6px; background: var(--dim); border-radius: 1px; }
  .dot.on { background: var(--ok); }

  .nav-overview {
    width: 100%; text-align: left; background: none; border: none;
    border-bottom: 1px solid var(--line); border-left: 2px solid transparent;
    padding: 9px 14px; font-size: 12px; color: var(--muted); cursor: pointer;
    display: flex; justify-content: space-between; align-items: center;
  }
  .nav-overview:hover { background: var(--hover); color: var(--text); }
  .nav-overview.active { background: var(--active); color: var(--text); border-left-color: var(--text); font-weight: 500; }

  .side-bar-filter {
    padding: 10px 12px 8px; border-bottom: 1px solid var(--line);
    display: flex; flex-direction: column; gap: 8px;
  }
  .search {
    width: 100%; background: var(--bg); border: 1px solid var(--line);
    border-radius: 2px; padding: 6px 8px; font-size: 12px; outline: none;
  }
  .search:focus { border-color: var(--line-strong); }
  .seg { display: flex; gap: 12px; }
  .seg-btn {
    background: none; border: none; padding: 2px 0; font-size: 11.5px;
    color: var(--dim); cursor: pointer; border-bottom: 1px solid transparent;
  }
  .seg-btn:hover { color: var(--muted); }
  .seg-btn.active { color: var(--text); border-bottom-color: var(--text); font-weight: 500; }

  .session-list { flex: 1; overflow-y: auto; }
  .ws-label {
    font-family: var(--mono); font-size: 10px; color: var(--dim);
    padding: 12px 14px 5px; letter-spacing: .04em;
    white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
  }
  .session-row {
    padding: 9px 14px; border-bottom: 1px solid var(--line);
    border-left: 2px solid transparent; cursor: pointer;
  }
  .session-row:hover { background: var(--hover); }
  .session-row.active { background: var(--active); border-left-color: var(--text); }
  .sr-top { display: flex; justify-content: space-between; align-items: baseline; gap: 8px; }
  .sr-title {
    font-size: 12.5px; font-weight: 500; line-height: 1.35;
    white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
  }
  .sr-score { font-family: var(--mono); font-size: 11px; font-weight: 600; flex-shrink: 0; }
  .c-ok { color: var(--ok); }
  .c-warn { color: var(--warn); }
  .c-err { color: var(--err); }
  .sr-meta {
    margin-top: 3px; font-family: var(--mono); font-size: 10.5px; color: var(--dim);
    white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
  }

  /* Main */
  .main { display: flex; flex-direction: column; overflow: hidden; }
  .header {
    padding: 14px 24px 12px; border-bottom: 1px solid var(--line);
    display: flex; justify-content: space-between; align-items: flex-start; gap: 16px;
  }
  .title { margin: 0 0 4px; font-size: 16px; font-weight: 600; line-height: 1.3; }
  .sub {
    font-family: var(--mono); font-size: 11px; color: var(--muted);
    display: flex; flex-wrap: wrap; gap: 10px; align-items: center;
  }
  .link-btn {
    background: none; border: none; padding: 0; color: var(--text);
    text-decoration: underline; text-underline-offset: 2px;
    font-family: var(--mono); font-size: 11px; cursor: pointer;
  }
  .actions { display: flex; gap: 6px; flex-shrink: 0; }
  .btn {
    background: transparent; border: 1px solid var(--line-strong); border-radius: 2px;
    padding: 5px 10px; font-size: 11.5px; color: var(--muted); cursor: pointer;
    white-space: nowrap;
  }
  .btn:hover { color: var(--text); border-color: var(--muted); background: var(--hover); }
  .btn.solid { background: var(--text); color: var(--bg); border-color: var(--text); font-weight: 600; }
  .btn.solid:hover { opacity: .88; }

  /* Inline Metrics Strip */
  .strip {
    display: flex; flex-wrap: wrap; border-bottom: 1px solid var(--line);
    background: var(--surface);
  }
  .metric {
    padding: 8px 13px; border-right: 1px solid var(--line);
    display: flex; align-items: baseline; gap: 6px; white-space: nowrap;
  }
  .metric:last-child { border-right: none; }
  .m-k { font-size: 10.5px; text-transform: uppercase; letter-spacing: .05em; color: var(--dim); }
  .m-v { font-family: var(--mono); font-size: 12.5px; font-weight: 600; }

  /* Tabs */
  .tabs {
    padding: 0 24px; border-bottom: 1px solid var(--line);
    display: flex; gap: 20px; align-items: center; overflow-x: auto;
  }
  .tab {
    background: none; border: none; border-bottom: 2px solid transparent;
    padding: 10px 0; font-size: 12.5px; color: var(--muted); cursor: pointer;
    display: inline-flex; align-items: center; gap: 6px; white-space: nowrap;
  }
  .tab:hover { color: var(--text); }
  .tab.active { color: var(--text); border-bottom-color: var(--text); font-weight: 500; }
  .cnt { font-family: var(--mono); font-size: 11px; color: var(--dim); }

  .content { flex: 1; overflow-y: auto; padding: 0 24px 48px; }

  /* Toolbar (Timeline) */
  .toolbar {
    position: sticky; top: 0; z-index: 2; background: var(--bg);
    padding: 10px 0; border-bottom: 1px solid var(--line);
    display: flex; align-items: center; gap: 8px; flex-wrap: wrap;
  }
  .ev-search {
    width: 190px; background: var(--surface); border: 1px solid var(--line-strong);
    border-radius: 2px; padding: 4px 8px; font-size: 11.5px; outline: none;
  }
  .ev-search:focus { border-color: var(--muted); }
  .slider { flex: 1; min-width: 110px; accent-color: var(--text); height: 3px; }
  .step-txt { font-family: var(--mono); font-size: 11.5px; color: var(--muted); min-width: 52px; text-align: right; }
  .select {
    background: var(--surface); border: 1px solid var(--line-strong); border-radius: 2px;
    padding: 4px 8px; font-size: 11.5px; color: var(--text); outline: none;
  }

  /* Timeline Log Rows */
  .ev-row {
    border-bottom: 1px solid var(--line);
    border-left: 2px solid transparent;
    padding: 9px 10px; cursor: pointer;
  }
  .ev-row:hover { background: var(--hover); }
  .ev-row.failed { border-left-color: var(--err); }
  .ev-row.rewind { border-left-color: var(--warn); }
  .ev-row.cursor { background: var(--hover); border-left-color: var(--muted); }
  .ev-row.highlight { background: var(--active); border-left-color: var(--text); }
  .ev-line {
    display: grid; grid-template-columns: 34px 66px 128px 1fr auto;
    align-items: center; gap: 10px;
  }
  @media (max-width: 720px) {
    .ev-line { grid-template-columns: 30px 100px 1fr auto; }
    .ev-ts { display: none; }
  }
  .ev-idx { font-family: var(--mono); font-size: 11px; color: var(--dim); }
  .ev-ts { font-family: var(--mono); font-size: 11px; color: var(--dim); }
  .ev-kind {
    font-family: var(--mono); font-size: 11px; color: var(--muted);
    white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
  }
  .ev-title {
    font-size: 13px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
  }
  .ev-dur { font-family: var(--mono); font-size: 11px; color: var(--dim); white-space: nowrap; }
  .ev-err-preview {
    margin: 4px 0 0 110px; font-family: var(--mono); font-size: 11.5px; color: #f87171;
    white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
  }
  .ev-detail {
    margin: 8px 0 2px 34px; padding: 10px 12px;
    background: var(--surface); border: 1px solid var(--line); border-radius: 2px;
    font-family: var(--mono); font-size: 11.5px; line-height: 1.55;
    white-space: pre-wrap; word-break: break-word; max-height: 260px; overflow: auto;
    color: #cfd5e2;
  }
  .ev-detail-err {
    margin: 8px 0 0 34px; padding: 8px 10px;
    background: rgba(239,68,68,.08); border-left: 2px solid var(--err);
    font-family: var(--mono); font-size: 11.5px; color: #fca5a5; white-space: pre-wrap;
  }

  /* Doctor */
  .finding {
    padding: 13px 0 13px 14px; border-bottom: 1px solid var(--line);
    border-left: 2px solid var(--dim);
  }
  .finding.error { border-left-color: var(--err); }
  .finding.warn { border-left-color: var(--warn); }
  .f-top { display: flex; justify-content: space-between; align-items: baseline; gap: 12px; }
  .f-title { font-size: 13.5px; font-weight: 600; }
  .f-rule { font-family: var(--mono); font-size: 11px; color: var(--dim); white-space: nowrap; }
  .f-desc { margin-top: 4px; font-size: 12.5px; color: var(--muted); }
  .f-fix { margin-top: 4px; font-size: 12.5px; color: var(--text); }
  .f-jumps { margin-top: 8px; display: flex; gap: 6px; flex-wrap: wrap; }

  /* Analytics & Tables */
  .grid-2 { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 28px; padding-top: 16px; }
  @media (max-width: 820px) { .grid-2 { grid-template-columns: 1fr; } }
  .sec-title {
    margin: 0 0 10px; padding-bottom: 6px; border-bottom: 1px solid var(--line);
    font-family: var(--mono); font-size: 11px; text-transform: uppercase;
    letter-spacing: .06em; color: var(--dim);
  }
  .bar-row { margin-bottom: 11px; }
  .bar-top { display: flex; justify-content: space-between; font-family: var(--mono); font-size: 11.5px; margin-bottom: 4px; gap: 8px; }
  .bar-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .bar-track { height: 4px; background: var(--line); display: flex; }
  .b-ok { background: var(--text); height: 100%; }
  .b-err { background: var(--err); height: 100%; }
  .b-warn { background: var(--warn); height: 100%; }
  .b-dim { background: var(--dim); height: 100%; }

  .tbl { width: 100%; border-collapse: collapse; font-size: 12px; }
  .tbl th {
    text-align: left; font-family: var(--mono); font-size: 10.5px; font-weight: 500;
    color: var(--dim); text-transform: uppercase; letter-spacing: .04em;
    padding: 6px 8px 6px 0; border-bottom: 1px solid var(--line);
  }
  .tbl td {
    padding: 8px 8px 8px 0; border-bottom: 1px solid var(--line);
    font-family: var(--mono); font-size: 11.5px;
  }
  .tbl th.num, .tbl td.num { text-align: right; }

  .list-item {
    display: flex; justify-content: space-between; align-items: baseline; gap: 10px;
    padding: 7px 0; border-bottom: 1px solid var(--line); font-size: 12.5px;
  }
  .mono { font-family: var(--mono); font-size: 11px; color: var(--muted); }
  .code {
    background: var(--surface); border: 1px solid var(--line); border-radius: 2px;
    padding: 12px 14px; font-family: var(--mono); font-size: 12px; white-space: pre-wrap; overflow: auto;
  }
  .empty { padding: 48px 16px; text-align: center; color: var(--dim); font-size: 13px; }

  /* Shortcut Footer Bar */
  .kbd-bar {
    border-top: 1px solid var(--line); background: var(--surface);
    padding: 6px 24px; font-family: var(--mono); font-size: 11px; color: var(--dim);
    display: flex; flex-wrap: wrap; gap: 14px; align-items: center;
  }
  .kbd { color: var(--text); border: 1px solid var(--line-strong); padding: 0 4px; border-radius: 2px; margin-right: 4px; }

  .toast {
    position: fixed; bottom: 16px; right: 16px; background: var(--text); color: var(--bg);
    padding: 7px 12px; border-radius: 2px; font-size: 12px; font-weight: 600;
    opacity: 0; pointer-events: none; transition: opacity .15s;
  }
  .toast.show { opacity: 1; }
</style>
</head>
<body>
<div class="shell">
  <aside class="sidebar">
    <div class="brand">
      <span class="brand-name">grok-trace</span>
      <span class="live"><span class="dot" id="live-dot"></span><span id="live-text">CONNECTING</span></span>
    </div>
    <button class="nav-overview" id="btn-overview">
      <span>Workspace Overview</span>
      <span class="mono" id="ov-count">0</span>
    </button>
    <div class="side-bar-filter">
      <input class="search" id="search" type="search" placeholder="Search sessions..." />
      <div class="seg" id="health-filters">
        <button class="seg-btn active" data-filter="all">All</button>
        <button class="seg-btn" data-filter="critical">Critical</button>
        <button class="seg-btn" data-filter="degraded">Degraded</button>
        <button class="seg-btn" data-filter="healthy">Healthy</button>
      </div>
    </div>
    <div class="session-list" id="session-list"></div>
  </aside>

  <main class="main" id="main">
    <div class="empty">Loading sessions...</div>
  </main>
</div>
<div class="toast" id="toast"></div>

<script>
(() => {
  const state = {
    view: "session", // "session" | "overview"
    sessionsRoot: "",
    xaiConfigured: false,
    sessions: [],
    stats: null,
    selectedId: null,
    currentSession: null,
    compareBaseId: null,
    currentDiff: null,
    search: "",
    healthFilter: "all",
    activeTab: "timeline",
    replayStep: 0,
    eventFilter: "all",
    eventQuery: "",
    playing: false,
    playTimer: null,
    expanded: new Set(),
    cursorIndex: null,
    highlightIndex: null,
    showShortcuts: false,
    diagnosisBySession: {},
    diagnosing: false,
  };

  const esc = (v) => String(v ?? "")
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

  const fmtDur = (ms) => {
    if (!ms || ms < 1000) return (ms || 0) + "ms";
    const s = ms / 1000;
    return s < 60 ? s.toFixed(1) + "s" : Math.floor(s / 60) + "m " + Math.round(s % 60) + "s";
  };

  const fmtTok = (n) => n >= 1000 ? (n / 1000).toFixed(1) + "k" : String(n || 0);
  const scoreClass = (st) => st === "healthy" ? "c-ok" : st === "degraded" ? "c-warn" : "c-err";
  const signed = (n, suf = "") => (n > 0 ? "+" : "") + n + suf;

  function toast(msg) {
    const el = document.getElementById("toast");
    el.textContent = msg;
    el.classList.add("show");
    clearTimeout(el._t);
    el._t = setTimeout(() => el.classList.remove("show"), 2200);
  }

  function stopPlay() {
    state.playing = false;
    if (state.playTimer) { clearInterval(state.playTimer); state.playTimer = null; }
  }

  function getVisibleEvents() {
    const s = state.currentSession;
    if (!s) return [];
    const q = state.eventQuery.trim().toLowerCase();
    return s.timeline.slice(0, state.replayStep).filter(ev => {
      if (state.eventFilter === "failed") {
        if (!ev.toolCall || (ev.toolCall.status !== "failed" && ev.toolCall.status !== "pending" && ev.toolCall.status !== "in_progress")) return false;
      } else if (state.eventFilter !== "all" && ev.kind !== state.eventFilter) {
        return false;
      }
      if (!q) return true;
      const tc = ev.toolCall;
      const hay = [
        ev.title,
        ev.kind,
        ev.text || "",
        tc ? tc.name : "",
        tc ? tc.status : "",
        tc ? (tc.filePath || "") : "",
        tc ? (tc.error || "") : "",
        tc ? (tc.output || "") : "",
        tc && tc.input ? JSON.stringify(tc.input) : "",
      ].join(" ").toLowerCase();
      return hay.includes(q);
    });
  }

  async function fetchSessions(keep = true) {
    const [sRes, stRes] = await Promise.all([fetch("/api/sessions"), fetch("/api/stats")]);
    const data = await sRes.json();
    state.stats = await stRes.json();
    state.sessionsRoot = data.sessionsRoot || "";
    state.xaiConfigured = Boolean(data.xaiConfigured);
    state.sessions = data.sessions || [];
    document.getElementById("ov-count").textContent = String(state.sessions.length);
    renderSidebar();

    if (state.sessions.length === 0) {
      state.selectedId = null;
      state.currentSession = null;
      renderMain();
      return;
    }

    if (state.view === "overview") {
      renderMain();
      return;
    }

    const id = keep && state.selectedId && state.sessions.some(s => s.id === state.selectedId)
      ? state.selectedId : state.sessions[0].id;
    await selectSession(id, keep);
  }

  async function selectSession(id, preserve = false) {
    stopPlay();
    state.view = "session";
    const same = state.selectedId === id;
    state.selectedId = id;
    renderSidebar();

    const res = await fetch("/api/sessions/" + encodeURIComponent(id));
    if (!res.ok) return;
    const s = await res.json();
    state.currentSession = s;
    if (!preserve || !same) {
      state.replayStep = s.timeline.length;
      state.highlightIndex = null;
      state.cursorIndex = null;
      state.eventQuery = "";
      state.expanded = new Set();
      state.currentDiff = null;
      // Pick sensible default comparison base (parent session if forked, else another session)
      const parentExists = s.meta.parentSessionId && state.sessions.some(x => x.id === s.meta.parentSessionId);
      const other = state.sessions.find(x => x.id !== s.id);
      state.compareBaseId = parentExists ? s.meta.parentSessionId : (other ? other.id : null);
    } else {
      state.replayStep = Math.min(Math.max(1, state.replayStep), s.timeline.length);
    }
    if (state.activeTab === "compare" && state.compareBaseId) {
      await loadDiff(state.compareBaseId, s.id);
    }
    renderMain();
  }

  async function loadDiff(baseId, targetId) {
    if (!baseId || !targetId || baseId === targetId) {
      state.currentDiff = null;
      return;
    }
    const res = await fetch("/api/diff?base=" + encodeURIComponent(baseId) + "&target=" + encodeURIComponent(targetId));
    state.currentDiff = res.ok ? await res.json() : null;
  }

  function renderSidebar() {
    document.getElementById("btn-overview").classList.toggle("active", state.view === "overview");
    const el = document.getElementById("session-list");
    const q = state.search.trim().toLowerCase();
    const list = state.sessions.filter(s => {
      if (state.healthFilter !== "all" && s.healthStatus !== state.healthFilter) return false;
      if (!q) return true;
      return s.title.toLowerCase().includes(q) || s.id.toLowerCase().includes(q)
        || s.model.toLowerCase().includes(q) || s.cwd.toLowerCase().includes(q);
    });

    if (list.length === 0) {
      el.innerHTML = '<div class="empty">No matching sessions</div>';
      return;
    }

    const groups = new Map();
    for (const s of list) {
      const k = s.cwd || "(unknown)";
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k).push(s);
    }

    let html = "";
    for (const [ws, items] of groups.entries()) {
      const shortWs = ws.split(/[\\/]/).slice(-2).join("/") || ws;
      html += '<div class="ws-label" title="' + esc(ws) + '">' + esc(shortWs) + '</div>';
      for (const s of items) {
        const isAct = state.view === "session" && s.id === state.selectedId;
        html += \`
          <div class="session-row \${isAct ? "active" : ""}" data-id="\${esc(s.id)}">
            <div class="sr-top">
              <div class="sr-title" title="\${esc(s.title)}">\${esc(s.title)}</div>
              <span class="sr-score \${scoreClass(s.healthStatus)}">\${s.healthScore} \${esc(s.healthGrade)}</span>
            </div>
            <div class="sr-meta">\${esc(s.model)} · \${fmtTok(s.totalTokens)} tok · \${s.toolCallsTotal} tools\${s.toolCallsFailed ? " (" + s.toolCallsFailed + " fail)" : ""}\${s.parentSessionId ? " · fork" : ""}</div>
          </div>\`;
      }
    }
    el.innerHTML = html;
    el.querySelectorAll(".session-row").forEach(r => {
      r.onclick = () => selectSession(r.dataset.id, false);
    });
  }

  function renderOverview() {
    const main = document.getElementById("main");
    const st = state.stats;
    if (!st || st.totalSessions === 0) {
      main.innerHTML = '<div class="empty">No sessions discovered under <code>' + esc(state.sessionsRoot) + '</code></div>';
      return;
    }
    const failPct = Math.round(st.overallToolFailureRate * 100);
    const maxFile = Math.max(1, ...st.hotFiles.map(f => f.totalEdits + f.totalReads));

    main.innerHTML = \`
      <div class="header">
        <div>
          <h1 class="title">Workspace Overview</h1>
          <div class="sub"><span>root: \${esc(state.sessionsRoot)}</span><span>\${st.workspaces.length} workspace(s)</span></div>
        </div>
        <div class="actions">
          <button class="btn" id="btn-copy-rules">Copy GROK.md Rules</button>
          <button class="btn" id="btn-kbd">Keys ?</button>
        </div>
      </div>

      <div class="strip">
        <div class="metric"><span class="m-k">Sessions</span><span class="m-v">\${st.totalSessions} <span class="mono">(\${st.healthyCount} ok · \${st.degradedCount} warn · \${st.criticalCount} crit)</span></span></div>
        <div class="metric"><span class="m-k">Avg Health</span><span class="m-v">\${st.avgHealthScore}/100</span></div>
        <div class="metric"><span class="m-k">Total Tokens</span><span class="m-v">\${fmtTok(st.totalTokens)}</span></div>
        <div class="metric"><span class="m-k">Tool Failures</span><span class="m-v \${st.totalToolFailures ? "c-err" : ""}">\${st.totalToolFailures}/\${st.totalToolCalls} (\${failPct}%)</span></div>
        <div class="metric"><span class="m-k">Rewinds</span><span class="m-v">\${st.totalRewinds}</span></div>
      </div>

      <div class="content">
        <div class="grid-2">
          <div>
            <h3 class="sec-title">Performance by Model</h3>
            <table class="tbl">
              <thead><tr><th>Model</th><th class="num">Runs</th><th class="num">Avg Score</th><th class="num">Avg Tok</th><th class="num">Fail %</th></tr></thead>
              <tbody>
                \${st.byModel.map(m => \`
                  <tr>
                    <td>\${esc(m.model)}</td>
                    <td class="num">\${m.sessions}</td>
                    <td class="num \${m.avgScore>=80?'c-ok':m.avgScore>=55?'c-warn':'c-err'}">\${m.avgScore}</td>
                    <td class="num">\${fmtTok(m.avgTokens)}</td>
                    <td class="num \${m.toolFailureRate>=0.2?'c-err':''}">\${Math.round(m.toolFailureRate * 100)}%</td>
                  </tr>\`).join("")}
              </tbody>
            </table>
          </div>

          <div>
            <h3 class="sec-title">Top Recurring Doctor Rules</h3>
            \${st.topRules.length === 0 ? '<div class="mono">No recurring errors or warnings.</div>' : st.topRules.map(r => \`
              <div class="list-item">
                <span class="\${r.severity==='error'?'c-err':'c-warn'}" style="font-family:var(--mono);font-size:12px;">\${esc(r.rule)}</span>
                <span class="mono">\${r.count}x · \${r.sessionsAffected} session(s)</span>
              </div>\`).join("")}
          </div>

          <div>
            <h3 class="sec-title">Most Touched Files</h3>
            \${st.hotFiles.length === 0 ? '<div class="mono">No file paths recorded.</div>' : st.hotFiles.slice(0, 8).map(f => \`
              <div class="bar-row">
                <div class="bar-top">
                  <span class="bar-name" title="\${esc(f.path)}">\${esc(f.path)}</span>
                  <span class="mono \${f.totalEdits>=4?'c-warn':''}">\${f.totalEdits} edit · \${f.totalReads} read\${f.totalFailures?' · '+f.totalFailures+' fail':''}</span>
                </div>
                <div class="bar-track">
                  <div class="\${f.totalEdits>=4?'b-warn':'b-ok'}" style="width:\${(f.totalEdits / maxFile) * 100}%"></div>
                  <div class="b-dim" style="width:\${(f.totalReads / maxFile) * 100}%"></div>
                </div>
              </div>\`).join("")}
          </div>

          <div>
            <h3 class="sec-title">Workspaces</h3>
            \${st.workspaces.map(w => \`
              <div class="list-item">
                <span class="bar-name" title="\${esc(w.cwd)}" style="font-family:var(--mono);font-size:11.5px;">\${esc(w.cwd)}</span>
                <span class="mono" style="white-space:nowrap;flex-shrink:0;">\${w.sessions} \${w.sessions===1?'run':'runs'} · avg \${w.avgScore} · \${fmtTok(w.totalTokens)}</span>
              </div>\`).join("")}
          </div>
        </div>
      </div>
      \${renderKbdBar()}\`;

    document.getElementById("btn-copy-rules").onclick = async () => {
      const res = await fetch("/api/rules");
      const data = await res.json();
      try { await navigator.clipboard.writeText(data.markdown || ""); toast("Copied GROK.md guardrails"); }
      catch { toast("Clipboard unavailable — run grok-trace suggest-rules"); }
    };
    document.getElementById("btn-kbd").onclick = () => { state.showShortcuts = !state.showShortcuts; renderMain(); };
  }

  function renderKbdBar() {
    if (!state.showShortcuts) return "";
    return \`<div class="kbd-bar">
      <span><span class="kbd">/</span>search timeline</span>
      <span><span class="kbd">j</span><span class="kbd">k</span>move event</span>
      <span><span class="kbd">Enter</span>expand</span>
      <span><span class="kbd">Space</span>replay</span>
      <span><span class="kbd">1-5</span>tabs</span>
      <span><span class="kbd">o</span>overview</span>
      <span><span class="kbd">Esc</span>clear</span>
    </div>\`;
  }

  function renderMain() {
    if (state.view === "overview") {
      renderOverview();
      return;
    }

    const main = document.getElementById("main");
    const s = state.currentSession;
    if (!s) {
      main.innerHTML = '<div class="empty">No Grok Build sessions found in <code>' + esc(state.sessionsRoot) + '</code></div>';
      return;
    }

    main.innerHTML = \`
      <div class="header">
        <div style="min-width:0;">
          <h1 class="title">\${esc(s.meta.title)}</h1>
          <div class="sub">
            <span>\${esc(s.id)}</span>
            <span>\${esc(s.meta.model)}\${s.meta.reasoningEffort ? " (" + esc(s.meta.reasoningEffort) + ")" : ""}</span>
            <span>\${esc(s.meta.cwd)}</span>
            \${s.meta.parentSessionId ? \`<button class="link-btn" id="jump-parent">forked from \${esc(s.meta.parentSessionId)}</button>\` : ""}
          </div>
        </div>
        <div class="actions">
          <button class="btn" id="btn-kbd" title="Keyboard shortcuts">?</button>
          <button class="btn" id="btn-md">Copy MD</button>
          <button class="btn" id="btn-html">Export HTML</button>
          <button class="btn solid" id="btn-ai">Post-Mortem</button>
        </div>
      </div>

      <div class="strip">
        <div class="metric"><span class="m-k">Health</span><span class="m-v \${scoreClass(s.doctor.status)}">\${s.doctor.score}/100 (\${esc(s.doctor.grade)})</span></div>
        <div class="metric"><span class="m-k">Tokens</span><span class="m-v">\${fmtTok(s.signals.totalTokens)}</span></div>
        <div class="metric"><span class="m-k">Tools</span><span class="m-v">\${s.metrics.toolCallsTotal}\${s.metrics.toolCallsFailed ? \` <span class="c-err">(\${s.metrics.toolCallsFailed} fail)</span>\` : ""}</span></div>
        <div class="metric"><span class="m-k">Rewinds</span><span class="m-v">\${s.metrics.rewindCount}</span></div>
        <div class="metric"><span class="m-k">Plan</span><span class="m-v">\${s.metrics.planCompleted}/\${s.metrics.planTotal}</span></div>
        <div class="metric"><span class="m-k">Duration</span><span class="m-v">\${fmtDur(s.metrics.durationMs)}</span></div>
      </div>

      <div class="tabs">
        <button class="tab \${state.activeTab==='timeline'?'active':''}" data-tab="timeline">Timeline <span class="cnt">\${s.timeline.length}</span></button>
        <button class="tab \${state.activeTab==='doctor'?'active':''}" data-tab="doctor">Doctor <span class="cnt">\${s.doctor.findings.length}</span></button>
        <button class="tab \${state.activeTab==='analytics'?'active':''}" data-tab="analytics">Tools & Files <span class="cnt">\${s.metrics.fileStats.length}</span></button>
        <button class="tab \${state.activeTab==='compare'?'active':''}" data-tab="compare">Compare</button>
        <button class="tab \${state.activeTab==='ai'?'active':''}" data-tab="ai">Post-Mortem</button>
      </div>

      <div class="content" id="tab-body"></div>
      \${renderKbdBar()}\`;

    document.querySelectorAll(".tab").forEach(t => {
      t.onclick = async () => {
        state.activeTab = t.dataset.tab;
        if (state.activeTab === "compare" && state.compareBaseId && !state.currentDiff) {
          await loadDiff(state.compareBaseId, s.id);
        }
        renderMain();
      };
    });

    document.getElementById("btn-kbd").onclick = () => { state.showShortcuts = !state.showShortcuts; renderMain(); };

    const pBtn = document.getElementById("jump-parent");
    if (pBtn && s.meta.parentSessionId) {
      pBtn.onclick = () => {
        if (state.sessions.some(x => x.id === s.meta.parentSessionId)) selectSession(s.meta.parentSessionId, false);
        else toast("Parent session not found");
      };
    }

    document.getElementById("btn-html").onclick = () => {
      window.open("/api/sessions/" + encodeURIComponent(s.id) + "/export?format=html", "_blank");
    };
    document.getElementById("btn-md").onclick = async () => {
      const md = await (await fetch("/api/sessions/" + encodeURIComponent(s.id) + "/export?format=md")).text();
      try { await navigator.clipboard.writeText(md); toast("Copied redacted Markdown"); }
      catch { window.open("/api/sessions/" + encodeURIComponent(s.id) + "/export?format=md", "_blank"); }
    };
    document.getElementById("btn-ai").onclick = () => {
      state.activeTab = "ai";
      renderMain();
      if (state.xaiConfigured && !state.diagnosisBySession[s.id]) runAiDiagnosis();
    };

    renderTab();
  }

  function renderTimelineRowsOnly() {
    const listEl = document.getElementById("ev-list");
    const stepEl = document.getElementById("rp-step-txt");
    const s = state.currentSession;
    if (!listEl || !s) return;

    const rows = getVisibleEvents();
    if (stepEl) {
      stepEl.textContent = state.eventQuery.trim()
        ? rows.length + " match"
        : state.replayStep + "/" + s.timeline.length;
    }

    listEl.innerHTML = rows.length === 0
      ? '<div class="empty">No events match filter.</div>'
      : rows.map(renderEventRow).join("");

    listEl.querySelectorAll(".ev-row").forEach(r => {
      r.onclick = () => {
        const idx = Number(r.dataset.idx);
        state.cursorIndex = idx;
        if (state.expanded.has(idx)) state.expanded.delete(idx);
        else state.expanded.add(idx);
        renderTimelineRowsOnly();
      };
    });
  }

  function renderTab() {
    const body = document.getElementById("tab-body");
    const s = state.currentSession;
    if (!body || !s) return;

    if (state.activeTab === "timeline") {
      const max = Math.max(1, s.timeline.length);
      body.innerHTML = \`
        <div class="toolbar">
          <button class="btn" id="rp-prev" title="Previous step">◀</button>
          <button class="btn solid" id="rp-play" title="Space">\${state.playing ? "Pause" : "Replay"}</button>
          <button class="btn" id="rp-next" title="Next step">▶</button>
          <input class="slider" id="rp-slider" type="range" min="1" max="\${max}" value="\${Math.min(state.replayStep, max)}" />
          <span class="step-txt" id="rp-step-txt">\${state.replayStep}/\${s.timeline.length}</span>
          <input class="ev-search" id="ev-search" type="search" placeholder="/ Filter events..." value="\${esc(state.eventQuery)}" />
          <select class="select" id="ev-flt">
            <option value="all" \${state.eventFilter==="all"?"selected":""}>All events</option>
            <option value="tool_call" \${state.eventFilter==="tool_call"?"selected":""}>Tool calls</option>
            <option value="failed" \${state.eventFilter==="failed"?"selected":""}>Failed / dangling</option>
            <option value="user_message" \${state.eventFilter==="user_message"?"selected":""}>User</option>
            <option value="agent_message" \${state.eventFilter==="agent_message"?"selected":""}>Agent</option>
            <option value="agent_thought" \${state.eventFilter==="agent_thought"?"selected":""}>Thought</option>
            <option value="plan_update" \${state.eventFilter==="plan_update"?"selected":""}>Plan</option>
            <option value="rewind" \${state.eventFilter==="rewind"?"selected":""}>Rewind</option>
          </select>
        </div>
        <div id="ev-list"></div>\`;

      renderTimelineRowsOnly();

      document.getElementById("rp-prev").onclick = () => { stopPlay(); state.replayStep = Math.max(1, state.replayStep - 1); renderTab(); };
      document.getElementById("rp-next").onclick = () => { stopPlay(); state.replayStep = Math.min(s.timeline.length, state.replayStep + 1); renderTab(); };
      document.getElementById("rp-slider").oninput = (e) => { stopPlay(); state.replayStep = Number(e.target.value); renderTimelineRowsOnly(); };
      document.getElementById("ev-flt").onchange = (e) => { state.eventFilter = e.target.value; renderTimelineRowsOnly(); };
      document.getElementById("ev-search").oninput = (e) => { state.eventQuery = e.target.value; renderTimelineRowsOnly(); };
      document.getElementById("rp-play").onclick = togglePlay;

      if (state.highlightIndex !== null) {
        const el = document.getElementById("ev-" + state.highlightIndex);
        if (el) el.scrollIntoView({ behavior: "smooth", block: "center" });
      }
      return;
    }

    if (state.activeTab === "doctor") {
      if (s.doctor.findings.length === 0) {
        body.innerHTML = '<div class="empty c-ok">No issues detected across 9 deterministic ACP checks.</div>';
        return;
      }
      body.innerHTML = s.doctor.findings.map(f => \`
        <div class="finding \${esc(f.severity)}">
          <div class="f-top">
            <div class="f-title">\${esc(f.title)}</div>
            <span class="f-rule">\${esc(f.rule)} · -\${f.penalty}</span>
          </div>
          <div class="f-desc">\${esc(f.detail)}</div>
          <div class="f-fix">\${esc(f.recommendation)}</div>
          \${f.eventIndices.length ? \`<div class="f-jumps">\${f.eventIndices.slice(0, 8).map(i => \`<button class="btn jump-ev" data-idx="\${i}">Event #\${i + 1}</button>\`).join("")}</div>\` : ""}
        </div>\`).join("");

      body.querySelectorAll(".jump-ev").forEach(b => {
        b.onclick = () => {
          const idx = Number(b.dataset.idx);
          state.activeTab = "timeline";
          state.eventFilter = "all";
          state.eventQuery = "";
          state.replayStep = Math.max(state.replayStep, idx + 1);
          state.highlightIndex = idx;
          state.cursorIndex = idx;
          state.expanded.add(idx);
          renderMain();
        };
      });
      return;
    }

    if (state.activeTab === "analytics") {
      const maxTool = Math.max(1, ...s.metrics.toolStats.map(t => t.count));
      const maxFile = Math.max(1, ...s.metrics.fileStats.map(f => f.total));

      body.innerHTML = \`
        <div class="grid-2">
          <div>
            <h3 class="sec-title">Tools</h3>
            \${s.metrics.toolStats.length === 0 ? '<div class="mono">No tool calls</div>' : s.metrics.toolStats.map(t => \`
              <div class="bar-row">
                <div class="bar-top">
                  <span class="bar-name">\${esc(t.name)}</span>
                  <span class="mono">\${t.count} calls · \${t.failed} fail · \${fmtDur(t.avgDurationMs)}</span>
                </div>
                <div class="bar-track">
                  <div class="b-ok" style="width:\${(t.succeeded / maxTool) * 100}%"></div>
                  <div class="b-err" style="width:\${(t.failed / maxTool) * 100}%"></div>
                  <div class="b-dim" style="width:\${(t.pending / maxTool) * 100}%"></div>
                </div>
              </div>\`).join("")}
          </div>

          <div>
            <h3 class="sec-title">Files</h3>
            \${s.metrics.fileStats.length === 0 ? '<div class="mono">No file paths</div>' : s.metrics.fileStats.slice(0, 10).map(f => \`
              <div class="bar-row">
                <div class="bar-top">
                  <span class="bar-name" title="\${esc(f.path)}">\${esc(f.path)}</span>
                  <span class="mono \${f.edits >= 4 ? "c-warn" : ""}">\${f.edits} edit · \${f.reads} read\${f.failures ? " · " + f.failures + " fail" : ""}</span>
                </div>
                <div class="bar-track">
                  <div class="\${f.edits >= 4 ? "b-warn" : "b-ok"}" style="width:\${(f.edits / maxFile) * 100}%"></div>
                  <div class="b-dim" style="width:\${(f.reads / maxFile) * 100}%"></div>
                </div>
              </div>\`).join("")}
          </div>

          <div>
            <h3 class="sec-title">Plan</h3>
            \${s.plan.length === 0 ? '<div class="mono">No plan entries</div>' : s.plan.map(p => \`
              <div class="list-item">
                <span>\${esc(p.title)}</span>
                <span class="mono \${p.status==='completed'?'c-ok':p.status==='failed'?'c-err':'c-warn'}">\${esc(p.status)}</span>
              </div>\`).join("")}
          </div>

          <div>
            <h3 class="sec-title">Rewinds</h3>
            \${s.rewindPoints.length === 0 ? '<div class="mono">No rewind checkpoints</div>' : s.rewindPoints.map(r => \`
              <div class="list-item">
                <span>\${esc(r.label)}</span>
                <span class="mono">\${esc(r.timestamp ? r.timestamp.slice(11, 19) : r.id)}</span>
              </div>\`).join("")}
          </div>
        </div>\`;
      return;
    }

    if (state.activeTab === "compare") {
      const others = state.sessions.filter(x => x.id !== s.id);
      if (others.length === 0) {
        body.innerHTML = '<div class="empty">Need at least 2 sessions to compare.</div>';
        return;
      }
      const d = state.currentDiff;
      body.innerHTML = \`
        <div class="toolbar">
          <span class="mono">Baseline:</span>
          <select class="select" id="cmp-select">
            \${others.map(o => \`<option value="\${esc(o.id)}" \${o.id===state.compareBaseId?"selected":""}>\${esc(o.id)} (\${o.healthScore} \${esc(o.healthGrade)} · \${esc(o.model)})</option>\`).join("")}
          </select>
          <span class="mono">→ Current: <strong>\${esc(s.id)}</strong></span>
        </div>
        \${!d ? '<div class="empty">Loading diff...</div>' : \`
          <div class="grid-2">
            <div>
              <h3 class="sec-title">Metric Deltas</h3>
              <table class="tbl">
                <thead><tr><th>Metric</th><th class="num">Base</th><th class="num">Current</th><th class="num">Delta</th></tr></thead>
                <tbody>
                  <tr>
                    <td>Health Score</td>
                    <td class="num">\${d.base.score} (\${esc(d.base.grade)})</td>
                    <td class="num">\${d.target.score} (\${esc(d.target.grade)})</td>
                    <td class="num \${d.deltas.score>0?'c-ok':d.deltas.score<0?'c-err':''}">\${signed(d.deltas.score)}</td>
                  </tr>
                  <tr>
                    <td>Tokens</td>
                    <td class="num">\${fmtTok(d.base.totalTokens)}</td>
                    <td class="num">\${fmtTok(d.target.totalTokens)}</td>
                    <td class="num \${d.deltas.totalTokens<0?'c-ok':d.deltas.totalTokens>0?'c-warn':''}">\${signed(d.deltas.totalTokens)}\${d.deltas.totalTokensPct!==null?' ('+signed(d.deltas.totalTokensPct,'%')+')':''}</td>
                  </tr>
                  <tr>
                    <td>Tool Failures</td>
                    <td class="num">\${d.base.toolCallsFailed}/\${d.base.toolCallsTotal}</td>
                    <td class="num">\${d.target.toolCallsFailed}/\${d.target.toolCallsTotal}</td>
                    <td class="num \${d.deltas.toolCallsFailed<0?'c-ok':d.deltas.toolCallsFailed>0?'c-err':''}">\${signed(d.deltas.toolCallsFailed)} (\${signed(d.deltas.toolFailureRatePts,'pp')})</td>
                  </tr>
                  <tr>
                    <td>Rewinds</td>
                    <td class="num">\${d.base.rewindCount}</td>
                    <td class="num">\${d.target.rewindCount}</td>
                    <td class="num \${d.deltas.rewindCount<0?'c-ok':d.deltas.rewindCount>0?'c-warn':''}">\${signed(d.deltas.rewindCount)}</td>
                  </tr>
                  <tr>
                    <td>Duration</td>
                    <td class="num">\${fmtDur(d.base.durationMs)}</td>
                    <td class="num">\${fmtDur(d.target.durationMs)}</td>
                    <td class="num">\${signed(Math.round(d.deltas.durationMs/1000),'s')}</td>
                  </tr>
                </tbody>
              </table>
            </div>

            <div>
              <h3 class="sec-title">Doctor Finding Changes</h3>
              \${d.resolvedRules.length ? '<div class="list-item"><span class="c-ok">Resolved</span><span class="mono">' + esc(d.resolvedRules.join(", ")) + '</span></div>' : ""}
              \${d.introducedRules.length ? '<div class="list-item"><span class="c-err">Introduced</span><span class="mono">' + esc(d.introducedRules.join(", ")) + '</span></div>' : ""}
              \${d.persistentRules.length ? '<div class="list-item"><span class="c-warn">Persistent</span><span class="mono">' + esc(d.persistentRules.join(", ")) + '</span></div>' : ""}
              \${!d.resolvedRules.length && !d.introducedRules.length && !d.persistentRules.length ? '<div class="mono">No warning/error findings in either session.</div>' : ""}
            </div>

            <div>
              <h3 class="sec-title">Tool Comparison</h3>
              <table class="tbl">
                <thead><tr><th>Tool</th><th class="num">Base</th><th class="num">Current</th><th class="num">Fail Δ</th></tr></thead>
                <tbody>
                  \${d.toolDiff.map(t => \`
                    <tr>
                      <td>\${esc(t.name)}</td>
                      <td class="num">\${t.baseCalls} (\${t.baseFailed}f)</td>
                      <td class="num">\${t.targetCalls} (\${t.targetFailed}f)</td>
                      <td class="num \${t.targetFailed-t.baseFailed<0?'c-ok':t.targetFailed-t.baseFailed>0?'c-err':''}">\${signed(t.targetFailed - t.baseFailed)}</td>
                    </tr>\`).join("")}
                </tbody>
              </table>
            </div>

            <div>
              <h3 class="sec-title">File Overlap</h3>
              \${d.sharedFiles.length ? '<div class="list-item"><span>Shared</span><span class="mono">' + esc(d.sharedFiles.join(", ")) + '</span></div>' : ""}
              \${d.filesOnlyInBase.length ? '<div class="list-item"><span class="mono">Base only</span><span class="mono">' + esc(d.filesOnlyInBase.join(", ")) + '</span></div>' : ""}
              \${d.filesOnlyInTarget.length ? '<div class="list-item"><span class="mono">Current only</span><span class="mono">' + esc(d.filesOnlyInTarget.join(", ")) + '</span></div>' : ""}
            </div>
          </div>\`}\`;

      document.getElementById("cmp-select").onchange = async (e) => {
        state.compareBaseId = e.target.value;
        await loadDiff(state.compareBaseId, s.id);
        renderTab();
      };
      return;
    }

    if (state.activeTab === "ai") {
      const diag = state.diagnosisBySession[s.id];
      if (!state.xaiConfigured) {
        body.innerHTML = \`
          <div style="padding-top:16px;max-width:680px;">
            <p style="margin:0 0 10px;color:var(--muted);">Set <code>XAI_API_KEY</code> to analyze this trace via <code>POST https://api.x.ai/v1/responses</code> and draft <code>GROK.md</code> guardrails.</p>
            <div class="code">export XAI_API_KEY="xai-..."
grok-trace diagnose \${esc(s.id)}</div>
          </div>\`;
        return;
      }
      if (state.diagnosing) {
        body.innerHTML = '<div class="empty">Running POST /v1/responses...</div>';
        return;
      }
      if (!diag) {
        body.innerHTML = '<div style="padding-top:18px;"><button class="btn solid" id="run-xai">Run xAI Post-Mortem</button></div>';
        document.getElementById("run-xai").onclick = runAiDiagnosis;
        return;
      }
      if (diag.error) {
        body.innerHTML = \`<div style="padding-top:16px;"><div class="ev-detail-err" style="margin-left:0;">\${esc(diag.error)}</div><div style="margin-top:10px;"><button class="btn" id="retry-xai">Retry</button></div></div>\`;
        document.getElementById("retry-xai").onclick = runAiDiagnosis;
        return;
      }
      body.innerHTML = \`
        <div style="padding-top:16px;max-width:760px;">
          <div class="f-top" style="margin-bottom:10px;">
            <span class="mono">\${esc(diag.model)}</span>
            <button class="btn" id="rerun-xai">Re-run</button>
          </div>
          <p style="line-height:1.6;margin:0 0 16px;">\${esc(diag.rootCause)}</p>
          \${diag.recommendations?.length ? \`<h3 class="sec-title">Recommendations</h3>\${diag.recommendations.map(r => '<div class="list-item">' + esc(r) + '</div>').join("")}\` : ""}
          \${diag.grokMdRules?.length ? \`<h3 class="sec-title" style="margin-top:18px;">Suggested GROK.md Rules</h3><div class="code">\${esc(diag.grokMdRules.map(r => "- " + r).join("\\n"))}</div>\` : ""}
        </div>\`;
      document.getElementById("rerun-xai").onclick = runAiDiagnosis;
    }
  }

  function togglePlay() {
    const s = state.currentSession;
    if (!s) return;
    if (state.playing) { stopPlay(); renderTab(); return; }
    if (state.replayStep >= s.timeline.length) state.replayStep = 1;
    state.playing = true;
    renderTab();
    state.playTimer = setInterval(() => {
      if (state.replayStep >= s.timeline.length) { stopPlay(); renderTab(); return; }
      state.replayStep++;
      const sl = document.getElementById("rp-slider");
      if (sl) sl.value = String(state.replayStep);
      renderTimelineRowsOnly();
    }, 600);
  }

  function renderEventRow(ev) {
    const tc = ev.toolCall;
    const isFailed = tc && tc.status === "failed";
    const isRewind = ev.kind === "rewind";
    const isHl = state.highlightIndex === ev.index;
    const isCur = state.cursorIndex === ev.index;
    const isOpen = state.expanded.has(ev.index);
    const cls = [isFailed ? "failed" : "", isRewind ? "rewind" : "", isCur ? "cursor" : "", isHl ? "highlight" : ""].filter(Boolean).join(" ");

    const kindLabel = tc ? tc.name + " · " + tc.status : ev.kind;
    const kindCls = tc
      ? (tc.status === "failed" ? "c-err" : tc.status === "completed" ? "" : "c-warn")
      : (isRewind ? "c-warn" : "");
    const dur = tc && tc.durationMs !== undefined ? fmtDur(tc.durationMs) : "";

    const bodyText = tc
      ? [tc.filePath ? "file: " + tc.filePath : "", tc.input ? "input: " + JSON.stringify(tc.input) : "", tc.output || ""].filter(Boolean).join("\\n")
      : (ev.planTasks ? ev.planTasks.map(p => "[" + p.status + "] " + p.title).join("\\n") : (ev.text || ""));

    return \`
      <div class="ev-row \${cls}" id="ev-\${ev.index}" data-idx="\${ev.index}">
        <div class="ev-line">
          <span class="ev-idx">#\${ev.index + 1}</span>
          <span class="ev-ts">\${esc(ev.timestamp ? ev.timestamp.slice(11, 19) : "--:--:--")}</span>
          <span class="ev-kind \${kindCls}">\${esc(kindLabel)}</span>
          <span class="ev-title">\${esc(ev.title)}</span>
          <span class="ev-dur">\${esc(dur)} \${isOpen ? "▾" : "▸"}</span>
        </div>
        \${!isOpen && tc && tc.error ? \`<div class="ev-err-preview">\${esc(tc.error)}</div>\` : ""}
        \${isOpen && tc && tc.error ? \`<div class="ev-detail-err">\${esc(tc.error)}</div>\` : ""}
        \${isOpen && bodyText ? \`<div class="ev-detail">\${esc(bodyText)}</div>\` : ""}
      </div>\`;
  }

  async function runAiDiagnosis() {
    const s = state.currentSession;
    if (!s) return;
    state.diagnosing = true;
    renderTab();
    try {
      const res = await fetch("/api/sessions/" + encodeURIComponent(s.id) + "/diagnose", { method: "POST" });
      const data = await res.json();
      state.diagnosisBySession[s.id] = res.ok ? data : { error: data.error || "Request failed" };
    } catch (err) {
      state.diagnosisBySession[s.id] = { error: String(err) };
    } finally {
      state.diagnosing = false;
      renderTab();
    }
  }

  // Sidebar interactions
  document.getElementById("btn-overview").onclick = () => {
    stopPlay();
    state.view = "overview";
    renderSidebar();
    renderMain();
  };
  document.getElementById("search").oninput = (e) => { state.search = e.target.value; renderSidebar(); };
  document.querySelectorAll("#health-filters .seg-btn").forEach(btn => {
    btn.onclick = () => {
      document.querySelectorAll("#health-filters .seg-btn").forEach(b => b.classList.remove("active"));
      btn.classList.add("active");
      state.healthFilter = btn.dataset.filter;
      renderSidebar();
    };
  });

  // Keyboard shortcuts
  document.addEventListener("keydown", async (e) => {
    const tag = (e.target && e.target.tagName) ? e.target.tagName.toLowerCase() : "";
    const inField = tag === "input" || tag === "textarea" || tag === "select";

    if (e.key === "Escape") {
      if (inField) e.target.blur();
      if (state.eventQuery) { state.eventQuery = ""; renderTab(); }
      else if (state.showShortcuts) { state.showShortcuts = false; renderMain(); }
      return;
    }
    if (inField || e.metaKey || e.ctrlKey || e.altKey) return;

    if (e.key === "?") {
      e.preventDefault();
      state.showShortcuts = !state.showShortcuts;
      renderMain();
      return;
    }
    if (e.key === "o") {
      e.preventDefault();
      state.view = state.view === "overview" ? "session" : "overview";
      renderSidebar();
      renderMain();
      return;
    }
    if (state.view !== "session" || !state.currentSession) return;

    const tabMap = { "1": "timeline", "2": "doctor", "3": "analytics", "4": "compare", "5": "ai" };
    if (tabMap[e.key]) {
      e.preventDefault();
      state.activeTab = tabMap[e.key];
      if (state.activeTab === "compare" && state.compareBaseId && !state.currentDiff) {
        await loadDiff(state.compareBaseId, state.currentSession.id);
      }
      renderMain();
      return;
    }

    if (e.key === "/") {
      e.preventDefault();
      if (state.activeTab !== "timeline") { state.activeTab = "timeline"; renderMain(); }
      const inp = document.getElementById("ev-search");
      if (inp) inp.focus();
      return;
    }

    if (state.activeTab === "timeline") {
      if (e.key === " ") {
        e.preventDefault();
        togglePlay();
        return;
      }
      const visible = getVisibleEvents();
      if (visible.length === 0) return;

      if (e.key === "j" || e.key === "k") {
        e.preventDefault();
        const curPos = visible.findIndex(v => v.index === state.cursorIndex);
        let nextPos;
        if (e.key === "j") nextPos = curPos < 0 ? 0 : Math.min(visible.length - 1, curPos + 1);
        else nextPos = curPos < 0 ? visible.length - 1 : Math.max(0, curPos - 1);
        state.cursorIndex = visible[nextPos].index;
        state.highlightIndex = null;
        renderTimelineRowsOnly();
        const el = document.getElementById("ev-" + state.cursorIndex);
        if (el) el.scrollIntoView({ behavior: "smooth", block: "nearest" });
        return;
      }
      if (e.key === "Enter" && state.cursorIndex !== null) {
        e.preventDefault();
        if (state.expanded.has(state.cursorIndex)) state.expanded.delete(state.cursorIndex);
        else state.expanded.add(state.cursorIndex);
        renderTimelineRowsOnly();
      }
    }
  });

  const es = new EventSource("/api/events");
  es.onopen = () => {
    document.getElementById("live-dot").classList.add("on");
    document.getElementById("live-text").textContent = "LIVE";
  };
  es.onmessage = (ev) => {
    try { if (JSON.parse(ev.data).type === "sessions_changed") fetchSessions(true); } catch {}
  };
  es.onerror = () => {
    document.getElementById("live-dot").classList.remove("on");
    document.getElementById("live-text").textContent = "OFFLINE";
  };

  fetchSessions(false);
})();
</script>
</body>
</html>`;
}
