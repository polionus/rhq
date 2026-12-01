/* Research HQ dashboard: calm editorial UI, zero-build, reads data/*.json */
(() => {
  "use strict";

  const STATUS = [
    ["in_progress", "In progress"],
    ["blocked", "Blocked"],
    ["todo", "To do"],
    ["backlog", "Backlog"],
    ["done", "Done"],
  ];
  const BOARD_STATUS = [
    ["backlog", "Backlog"],
    ["todo", "To do"],
    ["in_progress", "In progress"],
    ["blocked", "Blocked"],
    ["done", "Done"],
  ];
  const STATUS_LABEL = Object.fromEntries([...STATUS, ["dropped", "Dropped"]]);
  const OPEN = new Set(["backlog", "todo", "in_progress", "blocked"]);
  const PRIO_RANK = { high: 0, medium: 1, low: 2 };
  const DAY = 86400000;

  const state = {
    index: null,
    projects: [],
    query: "",
    viewMode: localStorage.getItem("rhq-view") || "list",
    filters: { goal: "", stream: "", priority: "" },
  };
  const $ = (sel, el = document) => el.querySelector(sel);
  const app = $("#app");

  // ---------- helpers ----------
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const parseDate = (s) => { if (!s) return null; const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d); };
  const todayDate = () => { const n = new Date(); return new Date(n.getFullYear(), n.getMonth(), n.getDate()); };
  const daysBetween = (a, b) => Math.round((b - a) / DAY);
  const fmtDate = (s) => {
    const d = parseDate(s);
    if (!d) return "";
    return d.toLocaleDateString(undefined, { month: "short", day: "numeric", year: d.getFullYear() !== new Date().getFullYear() ? "numeric" : undefined });
  };
  const relDays = (s) => {
    const n = daysBetween(todayDate(), parseDate(s));
    if (n === 0) return "today";
    if (n === 1) return "tomorrow";
    if (n === -1) return "yesterday";
    return n > 0 ? `in ${n}d` : `${-n}d ago`;
  };
  const pct = (a, b) => (b ? Math.round((100 * a) / b) : 0);
  const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
  const live = (tasks) => tasks.filter((t) => t.status !== "dropped");
  const joinSep = (parts) => parts.filter(Boolean).join(`<span class="sep">·</span>`);

  function taskFlags(t) {
    const flags = [];
    if (!OPEN.has(t.status)) return flags;
    const today = todayDate();
    if (t.status === "blocked") flags.push({ cls: "bad", label: "Blocked" });
    if (t.due && parseDate(t.due) < today) flags.push({ cls: "bad", label: `Overdue ${relDays(t.due)}` });
    const age = daysBetween(parseDate(t.updated), today);
    if (t.status !== "backlog" && age >= (state.index.stale_after_days ?? 7)) flags.push({ cls: "warn", label: `Untouched ${age}d` });
    return flags;
  }

  function matches(t, p) {
    const q = state.query.trim().toLowerCase();
    if (!q) return true;
    const goal = p.goals.find((g) => g.id === t.goal);
    const stream = p.streams.find((s) => s.id === t.stream);
    return [t.id, t.title, t.notes, t.status, t.priority, goal?.title, stream?.name, p.name].join(" ").toLowerCase().includes(q);
  }

  function projectStats(p) {
    const tasks = live(p.tasks);
    const done = tasks.filter((t) => t.status === "done").length;
    const by = (s) => tasks.filter((t) => t.status === s).length;
    const today = todayDate();
    const attention = tasks.filter((t) => taskFlags(t).length).length;
    const lastLog = p.log.map((l) => l.date).sort().at(-1);
    const doneWeek = p.tasks.filter((t) => t.status === "done" && daysBetween(parseDate(t.updated), today) < 7).length;
    return {
      total: tasks.length, done, pct: pct(done, tasks.length),
      inProgress: by("in_progress"), todo: by("todo"), blocked: by("blocked"), backlog: by("backlog"),
      attention, lastLog, doneWeek,
    };
  }

  const tag = (label, cls = "") => `<span class="tag ${cls}">${esc(label)}</span>`;
  const projDot = (p) => `<span class="dot" style="background:${esc(p.color)}"></span>`;

  function taskRow(t, p, { showProject = false, showStatus = false } = {}) {
    const stream = p.streams.find((s) => s.id === t.stream);
    const goal = p.goals.find((g) => g.id === t.goal);
    const flags = taskFlags(t).filter((f) => !(showStatus && f.label === "Blocked"));

    const metaParts = [
      `<span class="mono">${esc(t.id)}</span>`,
      showProject ? `<span>${projDot(p)} ${esc(p.name)}</span>` : "",
      stream ? esc(stream.name) : "",
      goal && !showProject ? esc(goal.id) : "",
      t.priority === "high" && OPEN.has(t.status) ? `<span style="color:var(--bad)">High priority</span>` : "",
      t.due && OPEN.has(t.status) ? `Due ${fmtDate(t.due)} (${relDays(t.due)})` : "",
    ];

    const rightTags = [
      showStatus && t.status === "in_progress" ? tag("In progress", "info") : "",
      showStatus && t.status === "blocked" ? tag("Blocked", "bad") : "",
      ...flags.map((f) => tag(f.label, f.cls)),
    ].filter(Boolean);

    return `
      <div class="row-item">
        <div class="row-main">
          <div class="row-title">${esc(t.title)}</div>
          <div class="row-meta">${joinSep(metaParts)}</div>
          ${t.notes ? `<div class="row-note">${esc(t.notes)}</div>` : ""}
        </div>
        ${rightTags.length ? `<div class="row-right">${rightTags.join("")}</div>` : ""}
      </div>`;
  }

  // ---------- navigation ----------
  function renderTabs(route) {
    const tabs = [`<a class="tab ${route.view === "overview" ? "active" : ""}" href="#/">Overview</a>`];
    for (const p of state.projects) {
      tabs.push(`<a class="tab ${route.id === p.id ? "active" : ""}" href="#/p/${esc(p.id)}">${projDot(p)}${esc(p.name)}</a>`);
    }
    $("#tabs").innerHTML = tabs.join("");
  }

  // ---------- overview ----------
  function renderOverview() {
    const all = state.projects.flatMap((p) => live(p.tasks).map((t) => ({ t, p })));
    const stats = state.projects.map(projectStats);
    const sum = (k) => stats.reduce((a, s) => a + s[k], 0);
    const visible = all.filter(({ t, p }) => matches(t, p));

    const attention = visible
      .filter(({ t }) => taskFlags(t).length)
      .sort((a, b) => (a.t.status === "blocked" ? -1 : 0) - (b.t.status === "blocked" ? -1 : 0));

    const upNext = visible
      .filter(({ t }) => t.status === "in_progress" || t.status === "todo")
      .sort((a, b) => (a.t.status !== "in_progress") - (b.t.status !== "in_progress") || PRIO_RANK[a.t.priority] - PRIO_RANK[b.t.priority] || (a.t.due || "9999").localeCompare(b.t.due || "9999"))
      .slice(0, 8);

    const activity = state.projects
      .flatMap((p) => p.log.map((l) => ({ l, p })))
      .sort((a, b) => b.l.date.localeCompare(a.l.date))
      .slice(0, 6);

    const questions = state.projects.flatMap((p) => p.questions.filter((q) => q.status === "open").map((q) => ({ q, p })));
    const upcomingGoals = state.projects
      .flatMap((p) => p.goals.filter((g) => g.status === "active" && g.target).map((g) => ({ g, p })))
      .sort((a, b) => a.g.target.localeCompare(b.g.target))
      .slice(0, 5);

    const greeting = (() => { const h = new Date().getHours(); return h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening"; })();
    const owner = state.index.owner ? `, ${esc(state.index.owner.split(" ")[0])}` : "";
    const dateLine = new Date().toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric", year: "numeric" });

    app.innerHTML = `
      <section class="hero">
        <div>
          <h2>${greeting}${owner}</h2>
          <p class="sub">${dateLine}</p>
        </div>
        <div class="metrics">
          <div class="metric info"><span class="n">${sum("inProgress")}</span><span class="l">In progress</span></div>
          <div class="metric"><span class="n">${sum("todo")}</span><span class="l">To do</span></div>
          ${sum("attention") ? `<div class="metric bad"><span class="n">${sum("attention")}</span><span class="l">Attention</span></div>` : ""}
          <div class="metric ok"><span class="n">${pct(sum("done"), sum("total"))}%</span><span class="l">Complete (${sum("done")}/${sum("total")})</span></div>
        </div>
      </section>

      <section class="section">
        <div class="section-head"><h3>Projects</h3></div>
        <div class="grid cols-2">
          ${state.projects.map((p, i) => projectCard(p, stats[i])).join("")}
        </div>
      </section>

      ${attention.length ? `
        <section class="section">
          <div class="attention-box">
            <div class="section-head">
              <h3>Needs attention</h3>
              <span class="muted small">Blocked, overdue, or untouched ≥ ${state.index.stale_after_days}d</span>
            </div>
            <div class="list">${attention.map(({ t, p }) => taskRow(t, p, { showProject: true, showStatus: true })).join("")}</div>
          </div>
        </section>` : ""}

      <section class="section split">
        <div>
          <div class="section-head">
            <h3>Up next</h3>
            <span class="muted small">Sorted by priority & due date</span>
          </div>
          <div class="list">
            ${upNext.length ? upNext.map(({ t, p }) => taskRow(t, p, { showProject: true, showStatus: true })).join("") : `<div class="empty">No open tasks${state.query ? " match your search" : ""}.</div>`}
          </div>
        </div>

        <div>
          <div class="section-head"><h3>Upcoming goals</h3></div>
          <div class="list">
            ${upcomingGoals.length ? upcomingGoals.map(({ g, p }) => {
              const gt = live(p.tasks).filter((t) => t.goal === g.id);
              const d = gt.filter((t) => t.status === "done").length;
              const overdue = parseDate(g.target) < todayDate();
              return `
                <div class="row-item">
                  <div class="row-main">
                    <div class="row-title">${esc(g.title)}</div>
                    <div class="row-meta">${joinSep([`<span>${projDot(p)} ${esc(p.name)}</span>`, `${d}/${gt.length} tasks`])}</div>
                  </div>
                  <div class="row-right">${overdue ? tag(fmtDate(g.target), "bad") : esc(fmtDate(g.target))}</div>
                </div>`;
            }).join("") : `<div class="empty">No dated goals yet.</div>`}
          </div>
        </div>
      </section>

      <section class="section split">
        <div>
          <div class="section-head"><h3>Recent activity</h3></div>
          <div>
            ${activity.map(({ l, p }) => `
              <div class="log-row">
                <div class="log-date">${fmtDate(l.date)}</div>
                <div class="log-body"><strong>${esc(p.name)}</strong> — ${esc(l.entry)}</div>
              </div>`).join("") || `<div class="empty">No activity yet.</div>`}
          </div>
        </div>

        <div>
          <div class="section-head"><h3>Open questions</h3></div>
          <div class="list">
            ${questions.length ? questions.map(({ q, p }) => `
              <div class="row-item">
                <div class="row-main">
                  <div class="row-title">${esc(q.question)}</div>
                  <div class="row-meta">${joinSep([`<span class="mono">${esc(q.id)}</span>`, `<span>${projDot(p)} ${esc(p.name)}</span>`])}</div>
                </div>
              </div>`).join("") : `<div class="empty">No open questions.</div>`}
          </div>
        </div>
      </section>`;

    app.querySelectorAll(".pcard").forEach((el) => el.addEventListener("click", () => (location.hash = `#/p/${el.dataset.id}`)));
  }

  function projectCard(p, s) {
    const counts = [
      s.inProgress ? `${s.inProgress} in progress` : "",
      s.todo ? `${s.todo} to do` : "",
      `${s.done}/${s.total} done`,
    ].filter(Boolean).join(" · ");

    const activeGoals = p.goals.filter((g) => g.status === "active").length;
    const activeStreams = p.streams.filter((x) => x.status === "active").length;

    return `
      <article class="card pcard" data-id="${esc(p.id)}" style="--pc:${esc(p.color)}">
        <div class="pcard-head">
          <div class="pcard-title">${projDot(p)}<span>${esc(p.name)}</span>${p.status !== "active" ? tag(p.status) : ""}</div>
          <span class="pcard-pct">${s.pct}%</span>
        </div>
        <p class="pcard-desc">${esc(p.summary)}</p>
        <div class="bar"><i style="width:${s.pct}%"></i></div>
        <div class="pcard-foot">
          <span>${counts}</span>
          <span>${s.blocked ? tag(`${s.blocked} blocked`, "bad") : `${plural(activeGoals, "goal")} · ${plural(activeStreams, "stream")}`}</span>
        </div>
      </article>`;
  }

  // ---------- project view ----------
  function renderProject(id) {
    const p = state.projects.find((x) => x.id === id);
    if (!p) {
      app.innerHTML = `<div class="card error">Unknown project <b>${esc(id)}</b>. <a class="link" href="#/">Back to overview</a></div>`;
      return;
    }

    const s = projectStats(p);
    const repo = state.index.repo;
    const f = state.filters;
    const tasks = live(p.tasks).filter((t) =>
      matches(t, p) &&
      (!f.goal || t.goal === f.goal) &&
      (!f.stream || t.stream === f.stream) &&
      (!f.priority || t.priority === f.priority)
    );
    const sortTasks = (a, b) => PRIO_RANK[a.priority] - PRIO_RANK[b.priority] || (a.due || "9999").localeCompare(b.due || "9999");

    const links = [
      ...(p.links || []).filter((l) => l.url).map((l) => `<a class="link" href="${esc(l.url)}" target="_blank" rel="noopener">${esc(l.label)} ↗</a>`),
      repo ? `<a class="link" href="${esc(repo)}/blob/main/projects/${esc(p.id)}/notes.md" target="_blank" rel="noopener">Notes ↗</a>` : "",
      repo ? `<a class="link" href="${esc(repo)}/blob/main/projects/${esc(p.id)}/decisions.md" target="_blank" rel="noopener">Decisions ↗</a>` : "",
    ].filter(Boolean);

    const taskContent = state.viewMode === "board"
      ? `<div class="board">
          ${BOARD_STATUS.map(([key, label]) => {
            const col = tasks.filter((t) => t.status === key).sort(sortTasks);
            return `<div class="col">
              <div class="col-head"><span>${label}</span><span>${col.length}</span></div>
              ${col.map((t) => {
                const stream = p.streams.find((x) => x.id === t.stream);
                const meta = [
                  `<span class="mono">${esc(t.id)}</span>`,
                  stream ? esc(stream.name) : "",
                  t.due && OPEN.has(t.status) ? fmtDate(t.due) : "",
                ];
                return `<div class="bcard">
                  <div class="row-title">${esc(t.title)}</div>
                  <div class="row-meta">${joinSep(meta)}</div>
                  ${t.notes ? `<div class="row-note">${esc(t.notes)}</div>` : ""}
                </div>`;
              }).join("") || `<div class="empty small">—</div>`}
            </div>`;
          }).join("")}
        </div>`
      : `<div>
          ${STATUS.map(([key, label]) => {
            const group = tasks.filter((t) => t.status === key).sort(sortTasks);
            if (!group.length) return "";
            return `<div class="group">
              <div class="group-head"><span class="status-dot ${key}"></span><span>${label}</span><span class="muted">(${group.length})</span></div>
              <div class="list">${group.map((t) => taskRow(t, p)).join("")}</div>
            </div>`;
          }).join("") || `<div class="empty">No tasks match the current filters.</div>`}
        </div>`;

    app.innerHTML = `
      <section class="hero" style="--pc:${esc(p.color)}">
        <div>
          <h2>${projDot(p)} ${esc(p.name)}</h2>
          <p class="sub">${esc(p.summary)}</p>
          <div class="sub-links">
            <span>Started ${fmtDate(p.started)}</span>
            ${links.join("")}
          </div>
        </div>
        <div class="metrics">
          <div class="metric info"><span class="n">${s.inProgress}</span><span class="l">In progress</span></div>
          <div class="metric"><span class="n">${s.todo}</span><span class="l">To do</span></div>
          ${s.blocked ? `<div class="metric bad"><span class="n">${s.blocked}</span><span class="l">Blocked</span></div>` : ""}
          <div class="metric ok"><span class="n">${s.pct}%</span><span class="l">Done (${s.done}/${s.total})</span></div>
        </div>
      </section>

      <section class="section split" style="--pc:${esc(p.color)}">
        <div>
          <div class="section-head"><h3>Goals</h3></div>
          <div class="card">
            ${p.goals.length ? p.goals.map((g) => {
              const gt = live(p.tasks).filter((t) => t.goal === g.id);
              const d = gt.filter((t) => t.status === "done").length;
              const gp = g.status === "done" ? 100 : pct(d, gt.length);
              const overdue = g.status === "active" && g.target && parseDate(g.target) < todayDate();
              return `
                <div class="goal">
                  <div class="goal-top">
                    <div class="goal-title">${esc(g.title)}</div>
                    <span class="small muted">${d}/${gt.length}</span>
                  </div>
                  ${g.description ? `<div class="goal-desc">${esc(g.description)}</div>` : ""}
                  <div class="goal-meta">
                    <span class="mono">${esc(g.id)}</span>
                    ${g.target ? (overdue ? tag(`Target ${fmtDate(g.target)}`, "bad") : `<span>Target ${fmtDate(g.target)} (${relDays(g.target)})</span>`) : ""}
                    ${g.status !== "active" ? tag(g.status, g.status === "done" ? "ok" : "") : ""}
                  </div>
                  <div class="bar"><i style="width:${gp}%"></i></div>
                </div>`;
            }).join("") : `<div class="empty">No goals yet.</div>`}
          </div>
        </div>

        <div>
          <div class="section-head"><h3>Work streams</h3></div>
          <div class="list">
            ${p.streams.length ? p.streams.map((st) => {
              const stt = live(p.tasks).filter((t) => t.stream === st.id);
              const open = stt.filter((t) => OPEN.has(t.status)).length;
              return `
                <div class="row-item">
                  <div class="row-main">
                    <div class="row-title">${esc(st.name)}</div>
                    ${st.description ? `<div class="row-meta">${esc(st.description)}</div>` : ""}
                  </div>
                  <div class="row-right">${open} open · ${stt.length - open} done</div>
                </div>`;
            }).join("") : `<div class="empty">No work streams yet.</div>`}
          </div>
        </div>
      </section>

      <section class="section">
        <div class="section-head">
          <h3>Tasks (${tasks.length})</h3>
          <div class="controls">
            <select data-f="goal"><option value="">All goals</option>${p.goals.map((g) => `<option value="${esc(g.id)}" ${f.goal === g.id ? "selected" : ""}>${esc(g.id)} · ${esc(g.title)}</option>`).join("")}</select>
            <select data-f="stream"><option value="">All streams</option>${p.streams.map((x) => `<option value="${esc(x.id)}" ${f.stream === x.id ? "selected" : ""}>${esc(x.name)}</option>`).join("")}</select>
            <select data-f="priority"><option value="">Any priority</option>${Object.keys(PRIO_RANK).map((x) => `<option ${f.priority === x ? "selected" : ""}>${x}</option>`).join("")}</select>
            <div class="seg" role="group" aria-label="Task view">
              <button type="button" data-view="list" class="${state.viewMode === "list" ? "active" : ""}">List</button>
              <button type="button" data-view="board" class="${state.viewMode === "board" ? "active" : ""}">Board</button>
            </div>
          </div>
        </div>
        ${taskContent}
      </section>

      <section class="section split">
        <div>
          <div class="section-head"><h3>Progress log</h3></div>
          <div>
            ${[...p.log].sort((a, b) => b.date.localeCompare(a.date)).map((l) => `
              <div class="log-row">
                <div class="log-date">${fmtDate(l.date)}</div>
                <div class="log-body">${esc(l.entry)}</div>
              </div>`).join("") || `<div class="empty">No entries yet.</div>`}
          </div>
        </div>

        <div>
          <div class="section-head"><h3>Questions</h3></div>
          <div class="list">
            ${p.questions.length ? p.questions.map((q) => `
              <div class="row-item">
                <div class="row-main">
                  <div class="row-title">${esc(q.question)}</div>
                  ${q.answer ? `<div class="row-note">→ ${esc(q.answer)}</div>` : ""}
                  <div class="row-meta">${joinSep([`<span class="mono">${esc(q.id)}</span>`, fmtDate(q.created)])}</div>
                </div>
                <div class="row-right">${tag(q.status, q.status === "answered" ? "ok" : q.status === "open" ? "warn" : "")}</div>
              </div>`).join("") : `<div class="empty">No questions logged.</div>`}
          </div>
        </div>
      </section>`;

    app.querySelectorAll("select[data-f]").forEach((el) => el.addEventListener("change", () => {
      state.filters[el.dataset.f] = el.value;
      render();
    }));
    app.querySelectorAll("button[data-view]").forEach((el) => el.addEventListener("click", () => {
      state.viewMode = el.dataset.view;
      localStorage.setItem("rhq-view", state.viewMode);
      render();
    }));
  }

  // ---------- routing ----------
  function route() {
    const m = location.hash.match(/^#\/p\/([\w-]+)/);
    return m ? { view: "project", id: m[1] } : { view: "overview" };
  }
  let lastRoute = "";
  function render() {
    const r = route();
    const key = r.view + (r.id || "");
    if (key !== lastRoute) { state.filters = { goal: "", stream: "", priority: "" }; lastRoute = key; }
    renderTabs(r);
    r.view === "project" ? renderProject(r.id) : renderOverview();
  }

  // ---------- client-side AES-256-GCM decryption (Web Crypto API) ----------
  const b64ToBytes = (b64) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));

  async function decryptPayload(blob, passphrase) {
    const enc = new TextEncoder();
    const keyMaterial = await crypto.subtle.importKey("raw", enc.encode(passphrase), "PBKDF2", false, ["deriveKey"]);
    const key = await crypto.subtle.deriveKey(
      { name: "PBKDF2", salt: b64ToBytes(blob.salt), iterations: blob.iterations || 600000, hash: "SHA-256" },
      keyMaterial,
      { name: "AES-GCM", length: 256 },
      false,
      ["decrypt"]
    );
    const plainBuf = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: b64ToBytes(blob.iv) },
      key,
      b64ToBytes(blob.ciphertext)
    );
    return JSON.parse(new TextDecoder().decode(plainBuf));
  }

  function showLockScreen(blob, onUnlocked) {
    $("#tabs").innerHTML = "";
    $("#search").classList.add("hidden");
    $("#lock")?.classList.add("hidden");
    $("#footer").innerHTML = `<span>Research HQ · End-to-end encrypted (AES-256-GCM)</span>`;

    app.innerHTML = `
      <div class="lock-wrap">
        <div class="lock-card">
          <h2>Research HQ</h2>
          <p class="sub">Enter your passphrase to decrypt your dashboard locally in this browser.</p>
          <form class="lock-form" id="lock-form" autocomplete="off">
            <input class="lock-input" id="lock-pass" type="password" placeholder="Passphrase" autocomplete="current-password" required autofocus>
            <div class="lock-row">
              <label class="lock-check"><input type="checkbox" id="lock-remember"> Remember on this device</label>
              <button class="lock-btn" id="lock-submit" type="submit">Unlock</button>
            </div>
            <div class="lock-err" id="lock-err" role="alert"></div>
          </form>
          <p class="lock-foot">Nothing is sent to a server. Decryption happens entirely in your browser.</p>
        </div>
      </div>`;

    const input = $("#lock-pass");
    const remember = $("#lock-remember");
    const submit = $("#lock-submit");
    const errEl = $("#lock-err");
    setTimeout(() => input?.focus(), 0);

    $("#lock-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      errEl.textContent = "";
      submit.disabled = true;
      submit.textContent = "Decrypting…";
      try {
        const pass = input.value;
        const data = await decryptPayload(blob, pass);
        sessionStorage.setItem("rhq-pass", pass);
        if (remember.checked) localStorage.setItem("rhq-pass", pass);
        else localStorage.removeItem("rhq-pass");
        onUnlocked(data);
      } catch {
        errEl.textContent = "Incorrect passphrase.";
        submit.disabled = false;
        submit.textContent = "Unlock";
        input.select();
      }
    });
  }

  // ---------- boot ----------
  async function getJSON(path) {
    const res = await fetch(`${path}?v=${Date.now()}`, { cache: "no-store" });
    if (!res.ok) throw new Error(`${path}: HTTP ${res.status}`);
    return res.json();
  }

  let wiredEvents = false;
  function mountDashboard(data, encryptedMode = false, encryptedBlob = null) {
    state.index = data.index;
    state.projects = data.projects;
    $("#search").classList.remove("hidden");

    const lockBtn = $("#lock");
    if (lockBtn) {
      if (encryptedMode) {
        lockBtn.classList.remove("hidden");
        lockBtn.onclick = () => {
          sessionStorage.removeItem("rhq-pass");
          localStorage.removeItem("rhq-pass");
          state.query = "";
          $("#search").value = "";
          showLockScreen(encryptedBlob, (d) => mountDashboard(d, true, encryptedBlob));
        };
      } else {
        lockBtn.classList.add("hidden");
      }
    }

    document.title = state.index.title;
    $("#site-title").textContent = state.index.title;
    const latest = state.projects.flatMap((p) => [...p.log.map((l) => l.date), ...p.tasks.map((t) => t.updated)]).sort().at(-1);
    $("#footer").innerHTML = `<span>${esc(state.index.title)}${latest ? ` · Updated ${fmtDate(latest)}` : ""}${encryptedMode ? " · Encrypted" : ""}</span>${state.index.repo ? `<a class="link" href="${esc(state.index.repo)}" target="_blank" rel="noopener">Private repository ↗</a>` : ""}`;

    if (!wiredEvents) {
      wiredEvents = true;
      let t;
      $("#search").addEventListener("input", (e) => { clearTimeout(t); t = setTimeout(() => { state.query = e.target.value; render(); }, 120); });
      document.addEventListener("keydown", (e) => {
        if (e.key === "/" && document.activeElement !== $("#search") && !$("#search").classList.contains("hidden")) { e.preventDefault(); $("#search").focus(); }
        if (e.key === "Escape" && document.activeElement === $("#search")) { $("#search").value = ""; state.query = ""; render(); $("#search").blur(); }
      });
      window.addEventListener("hashchange", () => { if (state.index) render(); });
    }
    render();
  }

  async function boot() {
    const saved = localStorage.getItem("rhq-theme-v2");
    if (saved) document.documentElement.dataset.theme = saved;
    $("#theme").addEventListener("click", () => {
      const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
      document.documentElement.dataset.theme = next;
      localStorage.setItem("rhq-theme-v2", next);
    });

    if (window.__RESEARCH_HQ_ENCRYPTED__) {
      let blob;
      try {
        blob = await getJSON("data/encrypted.json");
      } catch {
        $("#search").classList.add("hidden");
        app.innerHTML = `<div class="lock-wrap"><div class="lock-card"><h2>Research HQ</h2><p class="sub">No encrypted snapshot has been published yet.</p><p class="lock-foot">Run <code>python3 scripts/publish.py</code> in your private <code>research-hq</code> repo to set your passphrase and publish.</p></div></div>`;
        return;
      }
      const cached = sessionStorage.getItem("rhq-pass") || localStorage.getItem("rhq-pass");
      if (cached) {
        try {
          const data = await decryptPayload(blob, cached);
          mountDashboard(data, true, blob);
          return;
        } catch {
          sessionStorage.removeItem("rhq-pass");
          localStorage.removeItem("rhq-pass");
        }
      }
      showLockScreen(blob, (d) => mountDashboard(d, true, blob));
      return;
    }

    try {
      let data;
      if (location.protocol === "file:" && window.__RESEARCH_HQ_DATA__) {
        data = window.__RESEARCH_HQ_DATA__;
      } else {
        try {
          const index = await getJSON("data/index.json");
          const projects = await Promise.all(index.projects.map((id) => getJSON(`data/projects/${id}.json`)));
          data = { index, projects };
        } catch (err) {
          if (window.__RESEARCH_HQ_DATA__) data = window.__RESEARCH_HQ_DATA__;
          else throw err;
        }
      }
      mountDashboard(data, false, null);
    } catch (e) {
      app.innerHTML = `<div class="card error"><h3>Could not load data</h3><p class="muted">${esc(e.message)}</p><p class="small muted">Run <code>python3 scripts/pm.py build</code> to refresh the offline bundle.</p></div>`;
    }
  }

  boot();
})();
