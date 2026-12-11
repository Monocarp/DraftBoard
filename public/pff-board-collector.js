/*
 * PFF Big Board collector — runs inside YOUR signed-in browser tab on pff.com.
 *
 * Started from the bookmarklet on /admin/pff-board. It makes the same requests
 * the Big Board page makes when you browse it (the board list, then each
 * player's card), one at a time with a pause in between, and posts the results
 * to your admin site with a short-lived run code. It uses your own session and
 * stops if PFF rate-limits or signs you out; a re-run resumes where it left off.
 *
 * Fields are sent mostly as PFF returns them; mapping onto database columns
 * happens server-side (src/lib/pffBoard/mapping.ts).
 */
(() => {
  "use strict";

  const API_ORIGIN = new URL(document.currentScript.src).origin;
  const API = `${API_ORIGIN}/api/pff-board/collect`;
  const DELAY_MS = 700;   // pause between PFF requests
  const BATCH_SIZE = 10;  // players per upload

  if (!/(^|\.)pff\.com$/i.test(location.hostname)) {
    alert("Open pff.com first (signed in), then click the PFF Big Board collector bookmark.");
    return;
  }
  if (window.__pffBoardCollector) {
    window.__pffBoardCollector.show();
    return;
  }

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  // ─── PFF requests (the same ones the Big Board page makes) ───────────────

  class SignInError extends Error {}

  async function pffJson(path) {
    for (let attempt = 0; attempt < 4; attempt++) {
      const res = await fetch(path, { credentials: "same-origin", cache: "no-store", headers: { Accept: "application/json" } });
      if (res.status === 401 || res.status === 403) throw new SignInError("PFF says you're not signed in.");
      if (res.status === 429 || res.status >= 500) { await sleep(15000 * (attempt + 1)); continue; }
      if (!res.ok) throw new Error(`PFF returned HTTP ${res.status} for ${path}`);
      return res.json();
    }
    throw new Error("PFF kept refusing requests (rate limit or outage). Try again later — progress is saved.");
  }

  const toEntry = (p) => ({
    pffId: p.id,
    rank: p.pff_rank,
    previousRank: p.previous_rank ?? null,
    name: p.name || [p.first_name, p.last_name].filter(Boolean).join(" "),
    position: p.position || "",
    college: p.college || "",
    classYear: p.class || "",
    height: p.height || "",
    weight: p.weight != null ? String(p.weight) : "",
    age: p.age || "",
    analysis: p.ranking_analysis || "",
    grade: p.grade_1 && typeof p.grade_1.value === "number" ? p.grade_1.value : null,
  });

  // ─── Overlay UI ───────────────────────────────────────────────────────────

  const box = document.createElement("div");
  box.setAttribute("style", [
    "position:fixed", "top:16px", "right:16px", "z-index:2147483647", "width:340px",
    "background:#0d1320", "color:#e5e7eb", "border:1px solid #2a3a4e", "border-radius:12px",
    "box-shadow:0 10px 30px rgba(0,0,0,.5)", "font:13px/1.45 system-ui,-apple-system,Segoe UI,sans-serif", "padding:14px",
  ].join(";"));
  const btn = "width:100%;border-radius:8px;padding:8px;font:inherit;cursor:pointer;margin-top:8px";
  box.innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px">
      <strong style="font-size:14px;color:#fff">PFF Big Board collector</strong>
      <button data-x="close" style="all:unset;cursor:pointer;color:#9ca3af;font-size:16px;padding:0 4px" title="Hide">×</button>
    </div>
    <div data-x="setup">
      <label style="display:block;color:#9ca3af;margin-bottom:4px">Run code from your admin page</label>
      <input data-x="code" placeholder="XXXX-XXXX-XXXX" autocomplete="off" spellcheck="false"
        style="width:100%;box-sizing:border-box;background:#1a2332;color:#fff;border:1px solid #2a3a4e;border-radius:8px;padding:8px;font:inherit;letter-spacing:1px;text-transform:uppercase">
      <button data-x="start" style="${btn};background:#f97316;color:#fff;border:0;font-weight:600">Start collecting</button>
    </div>
    <div data-x="run" style="display:none">
      <div data-x="status" style="color:#fff;margin-bottom:6px"></div>
      <div style="height:6px;background:#1a2332;border-radius:99px;overflow:hidden"><div data-x="bar" style="height:100%;width:0;background:#f97316;transition:width .3s"></div></div>
      <div data-x="detail" style="color:#9ca3af;margin-top:6px;white-space:pre-line"></div>
      <div data-x="warn" style="display:none;color:#facc15;margin-top:6px">Keep this tab open and in front — Chrome slows down background tabs.</div>
      <button data-x="anyway" style="display:none;${btn};background:transparent;color:#facc15;border:1px solid #facc15">Collect anyway</button>
      <button data-x="stop" style="${btn};background:transparent;color:#d1d5db;border:1px solid #2a3a4e">Stop</button>
    </div>`;
  document.body.appendChild(box);
  const $ = (k) => box.querySelector(`[data-x="${k}"]`);

  let stopped = false;
  let running = false;

  const ui = {
    status(msg, color) { $("status").textContent = msg; $("status").style.color = color || "#fff"; },
    detail(msg) { $("detail").textContent = msg; },
    progress(done, total) { $("bar").style.width = total ? `${Math.round((done / total) * 100)}%` : "0"; },
  };

  $("close").onclick = () => { box.style.display = "none"; };
  $("stop").onclick = () => {
    if (running) { stopped = true; ui.status("Stopping after the current player…", "#facc15"); }
    else { box.remove(); delete window.__pffBoardCollector; }
  };
  document.addEventListener("visibilitychange", () => { $("warn").style.display = document.hidden && running ? "block" : "none"; });
  window.__pffBoardCollector = { show: () => { box.style.display = "block"; } };

  /** Resolves true if the user clicks "Collect anyway", false on Stop. */
  function askToContinue() {
    return new Promise((resolve) => {
      $("anyway").style.display = "block";
      $("anyway").onclick = () => { $("anyway").style.display = "none"; resolve(true); };
      const prevStop = $("stop").onclick;
      $("stop").onclick = () => { $("anyway").style.display = "none"; $("stop").onclick = prevStop; resolve(false); };
    });
  }

  // ─── Admin API ────────────────────────────────────────────────────────────

  let code = "";
  async function api(action, payload) {
    let lastErr;
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const res = await fetch(API, {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${code}` },
          body: JSON.stringify({ action, ...payload }),
        });
        const body = await res.json().catch(() => ({}));
        if (res.ok) return body;
        lastErr = new Error(body.error || `Admin site returned HTTP ${res.status}`);
        if (res.status < 500) break; // bad code, expired run, etc. — retrying won't help
      } catch {
        lastErr = new Error(`Could not reach your admin site (${API_ORIGIN}).`);
      }
      await sleep(1500 * (attempt + 1));
    }
    throw lastErr;
  }

  // ─── Run ──────────────────────────────────────────────────────────────────

  async function run() {
    code = $("code").value.trim();
    if (!code) { $("code").focus(); return; }
    $("setup").style.display = "none";
    $("run").style.display = "block";
    running = true;
    ui.status("Connecting to your admin site…");

    try {
      const start = await api("start", {});
      const year = start.draftYear;
      let manifest = start.manifest;

      // 1. The ranked board (one request, the same one the page makes on load).
      if (!manifest) {
        ui.status(`Reading the ${year} Big Board…`);
        const board = await pffJson(`/api/college/big_board?season=${year}&version=5`);
        const players = Array.isArray(board.players) ? board.players : [];
        if (!players.length) throw new Error(`PFF returned no players for the ${year} board. Check the draft year on your admin page.`);

        // Premium fields come back locked when the session isn't a subscriber's.
        const locked = players.filter((p) => p.grade_2 && p.grade_2.locked).length;
        if (locked > players.length / 2) {
          running = false;
          ui.status("You don't look signed in to PFF+ in this tab.", "#facc15");
          ui.detail("Scouting reports (Bottom Line, Pros/Cons, Shades Of) need your subscription. Sign in on pff.com, reload, and click the bookmark again — or collect ranks and bios only.");
          if (!(await askToContinue())) { ui.status("Stopped. Nothing was collected.", "#facc15"); ui.detail(""); return; }
          running = true;
        }

        manifest = players.map(toEntry).filter((e) => e.pffId && e.rank && e.name).sort((a, b) => a.rank - b.rank);
        await api("manifest", { entries: manifest, updatedAt: board.last_updated_at || null });
      }

      // 2. Each player's card (the request the page makes when you open a player).
      const received = new Set(start.received || []);
      const todo = manifest.filter((e) => !received.has(e.pffId));
      const total = manifest.length;
      let done = total - todo.length;
      let batch = [];
      const flush = async () => {
        if (!batch.length) return;
        await api("batch", { profiles: batch });
        batch = [];
      };

      ui.progress(done, total);
      for (const entry of todo) {
        if (stopped) break;
        ui.status(`Collecting players: ${done + 1} of ${total}`);
        ui.detail(`#${entry.rank} ${entry.name}`);
        const d = await pffJson(`/api/college/big_board/player?player_id=${entry.pffId}&season=${year}`);
        batch.push({ ...entry, dob: d.dob || "", deepAnalysis: d.deep_analysis ?? null, traits: d.traits ?? null });
        done++;
        ui.progress(done, total);
        if (batch.length >= BATCH_SIZE) await flush();
        await sleep(DELAY_MS);
      }
      await flush();

      if (stopped) {
        ui.status(`Stopped at ${done} of ${total}. Everything collected so far is saved.`, "#facc15");
        ui.detail("Click the bookmark again with the same code to resume.");
      } else {
        await api("finish", {});
        ui.status(`Done — ${total} players collected.`, "#4ade80");
        ui.detail("Go back to your admin page to review and import.");
      }
    } catch (e) {
      if (e instanceof SignInError) {
        ui.status("PFF says you're not signed in.", "#facc15");
        ui.detail("Sign in on pff.com, reload this page, then click the bookmark again with the same code. Progress is saved.");
      } else {
        ui.status(e.message || String(e), "#f87171");
        ui.detail("Progress so far is saved. Click the bookmark again with the same code to resume.");
      }
    } finally {
      running = false;
      $("warn").style.display = "none";
      $("stop").textContent = "Close";
      $("stop").onclick = () => { box.remove(); delete window.__pffBoardCollector; };
    }
  }

  $("start").onclick = run;
  $("code").addEventListener("keydown", (e) => { if (e.key === "Enter") run(); });
  $("code").focus();
})();
