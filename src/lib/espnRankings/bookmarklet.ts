// The ESPN collector bookmarklet. It runs on espn.com/nfl/draft/bestavailable in
// the admin's own browser, reads every page of the list there (the same pages a
// person would click through, one at a time with a pause between) and each
// player's details (the request ESPN's page makes when a player is opened, three
// at a time), then opens the admin page and hands it the rows with window.postMessage, retrying until
// the admin page confirms. "Copy data" is the fallback: paste it on the admin page.
//
// It is plain ES2017 in a string (not compiled TypeScript) so what runs on ESPN's
// page is exactly what is written here. No Next.js imports here.

import { ESPN_ORIGIN, MESSAGE_TYPE, RECEIVED_TYPE } from "./collect";

/**
 * Read one page of the list from its HTML. ESPN puts the page's data in an
 * inline script as `espn.draftcast.data = {...};`: `bestAvailable` holds the
 * page's 25 players (name, school, height, weight, link, "POS RK" and "OVR RK"
 * attributes, position id) and the page count; `positions` names the position
 * ids; `year` is the class. The grade and pre-draft analysis aren't in it (ESPN
 * loads those when a player is clicked open). Exported for tests.
 */
export const PARSE_PAGE = String.raw`
function parsePage(html) {
  var at = html.indexOf("espn.draftcast.data = ");
  if (at < 0) return null;
  var i = html.indexOf("{", at), depth = 0, inStr = false, esc = false, end = -1;
  for (var j = i; j < html.length; j++) {
    var c = html[j];
    if (inStr) { if (esc) esc = false; else if (c === "\\") esc = true; else if (c === '"') inStr = false; continue; }
    if (c === '"') inStr = true;
    else if (c === "{" || c === "[") depth++;
    else if (c === "}" || c === "]") { depth--; if (depth === 0) { end = j; break; } }
  }
  if (end < 0) return null;
  var data;
  try { data = JSON.parse(html.slice(i, end + 1)); } catch (e) { return null; }
  var ba = data.bestAvailable || {};
  var posNames = {};
  (ba.positions || []).concat(data.positions || []).forEach(function (p) { if (p && p.id != null) posNames[String(p.id)] = p.abbreviation || p.displayName || ""; });
  var rows = (ba.athletes || []).map(function (a) {
    var attr = {};
    (a.attributes || []).forEach(function (t) { attr[String(t.abbreviation || t.name || "").toUpperCase()] = t.displayValue; });
    var team = a.team || {};
    return {
      rank: attr["OVR RK"] || "",
      posRank: attr["POS RK"] || "",
      name: a.displayName || "",
      school: team.shortDisplayName || team.location || "",
      position: posNames[String((a.position || {}).id)] || "",
      height: a.displayHeight || "",
      weight: a.displayWeight || (a.weight ? String(a.weight) : ""),
      grade: "", analysis: "",
      url: a.link || "",
      espnId: a.id || ""
    };
  });
  return { rows: rows, classYear: data.year || null, pageCount: ba.pageCount || 1 };
}`;

/**
 * Read the grade and pre-draft analysis from ESPN's player details, the reply
 * ESPN's own page gets when a player's arrow is clicked
 * (site.web.api.espn.com/apis/site/v2/sports/football/nfl/draft/athlete/<id>):
 * `analysis` is a list of {type, text} where the "predraft" text is HTML, and a
 * grade, when ESPN gives one, is a "GRADE" attribute next to "POS RK" and
 * "OVR RK". `htmlToText` is passed in (the bookmarklet uses the browser's
 * DOMParser). Exported for tests.
 */
export const READ_DETAILS = String.raw`
function readDetails(json, htmlToText) {
  var out = { grade: "", analysis: "" };
  if (!json || typeof json !== "object") return out;
  var lists = [json.attributes, json.athlete && json.athlete.attributes];
  for (var l = 0; l < lists.length; l++) {
    (lists[l] || []).forEach(function (t) {
      if (t && String(t.abbreviation || t.name || "").toUpperCase() === "GRADE" && t.displayValue != null) out.grade = String(t.displayValue).trim();
    });
  }
  var pre = (json.analysis || []).filter(function (a) { return a && a.type === "predraft" && a.text; })[0];
  if (pre) {
    var html = String(pre.text).replace(/<br\s*\/?>/gi, "\n").replace(/<\/p>\s*<p[^>]*>/gi, "\n\n");
    out.analysis = htmlToText(html).replace(/[ \t\u00a0]+/g, " ").replace(/ *\n */g, "\n").replace(/\n{3,}/g, "\n\n").trim();
  }
  return out;
}`;

/** The bookmarklet's JavaScript (without the "javascript:" prefix). */
export function collectorSource(siteOrigin: string): string {
  return String.raw`(function () {
  var SITE = ${JSON.stringify(siteOrigin)};
  if (location.origin !== ${JSON.stringify(ESPN_ORIGIN)} || location.pathname.indexOf("/nfl/draft/bestavailable") !== 0) {
    alert("Open ESPN's NFL draft best available page first:\nhttps://www.espn.com/nfl/draft/bestavailable");
    return;
  }
  if (window.__draftboardEspn) return;
  window.__draftboardEspn = true;
  ${PARSE_PAGE}
  ${READ_DETAILS}

  var box = document.createElement("div");
  box.style.cssText = "position:fixed;top:12px;right:12px;z-index:2147483647;width:320px;padding:14px;border-radius:10px;background:#111827;color:#e5e7eb;font:13px/1.45 system-ui,sans-serif;box-shadow:0 8px 30px rgba(0,0,0,.4)";
  box.innerHTML = '<div style="font-weight:600;margin-bottom:6px">Draft board · ESPN collector</div><div data-s></div><div data-b style="margin-top:10px;display:flex;gap:8px;flex-wrap:wrap"></div>';
  document.body.appendChild(box);
  var status = box.querySelector("[data-s]"), buttons = box.querySelector("[data-b]");
  var say = function (m) { status.textContent = m; };
  var button = function (label, fn) {
    var b = document.createElement("button");
    b.textContent = label;
    b.style.cssText = "padding:6px 10px;border-radius:6px;border:0;background:#f97316;color:#fff;font-weight:600;cursor:pointer";
    b.onclick = fn;
    buttons.appendChild(b);
    return b;
  };
  var close = function () { box.remove(); window.__draftboardEspn = false; };

  var payload = { rows: [], classYear: null, pages: 0, problems: [] };
  var sleep = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };

  (async function () {
    var pageCount = 1;
    for (var page = 1; page <= pageCount && page <= 40; page++) {
      say("Reading page " + page + (pageCount > 1 ? " of " + pageCount : "") + "… (" + payload.rows.length + " players so far)");
      var got = null;
      try {
        var res = await fetch("/nfl/draft/bestavailable/_/position/ovr/page/" + page, { credentials: "include" });
        if (!res.ok) throw new Error("ESPN returned " + res.status);
        got = parsePage(await res.text());
        if (!got) throw new Error("no player data on the page");
      } catch (e) {
        payload.problems.push("Page " + page + " didn't load: " + (e && e.message));
        if (page === 1) break;
        continue;
      }
      pageCount = Math.max(pageCount, Number(got.pageCount) || 1);
      payload.pages = page;
      payload.classYear = payload.classYear || got.classYear;
      payload.rows = payload.rows.concat(got.rows);
      if (page < pageCount) await sleep(700);
    }
    if (!payload.rows.length) {
      say("No players found on ESPN's page. The page layout may have changed.");
      button("Close", close);
      return;
    }
    // The grade and pre-draft analysis aren't on the list pages: ESPN's page asks
    // its data service for them when a player is opened. Ask for each player the
    // same way, a few at a time.
    var notes = [];
    var withAnalysis = 0, failed = 0, done = 0;
    var htmlToText = function (html) { return new DOMParser().parseFromString(html, "text/html").body.textContent || ""; };
    var dc = (window.espn && window.espn.draftcast) || {};
    var i18n = (window.espn && window.espn.i18n) || {};
    var season = payload.classYear || dc.season || (dc.data && dc.data.year) || "";
    var detailsUrl = function (id) {
      return "https://site.web.api.espn.com/apis/site/v2/sports/football/nfl/draft/athlete/" + encodeURIComponent(id)
        + "?" + (season ? "season=" + season + "&" : "") + "region=" + (i18n.country || "us") + "&lang=en";
    };
    var getDetails = async function (row) {
      for (var attempt = 0; attempt < 3; attempt++) {
        try {
          var res = await fetch(detailsUrl(row.espnId));
          if (res.ok) return readDetails(await res.json(), htmlToText);
          if (res.status === 404) return null;
        } catch (e) { /* network hiccup: try again */ }
        await sleep(1000 * (attempt + 1));
      }
      throw new Error("no answer");
    };
    var queue = payload.rows.filter(function (r) { return r.espnId; });
    var worker = async function () {
      while (queue.length) {
        var row = queue.shift();
        try {
          var d = await getDetails(row);
          if (d && d.grade) row.grade = d.grade;
          if (d && d.analysis) { row.analysis = d.analysis; withAnalysis++; }
        } catch (e) { failed++; }
        done++;
        say("Getting ESPN's pre-draft analysis: " + done + " of " + payload.rows.length + "…");
        await sleep(150);
      }
    };
    await Promise.all([worker(), worker(), worker()]);
    if (failed) notes.push("ESPN didn't send the details for " + failed + " players; their ranks still import.");
    if (!withAnalysis && !failed) notes.push("ESPN has no pre-draft analysis for these players yet.");

    say("Read " + payload.rows.length + " players from " + payload.pages + " of " + pageCount + " pages" + (payload.classYear ? " (" + payload.classYear + " class)" : "")
      + ", with pre-draft analysis for " + withAnalysis + "." + (payload.problems.length || notes.length ? " " + payload.problems.concat(notes).join(" ") : ""));

    var send = button("Send to draft board", function () {
      var w = window.open(SITE + "/admin/espn?from=espn", "draftboard-espn");
      if (!w) { say("The browser blocked the new tab. Allow pop-ups for espn.com, or use Copy data."); return; }
      send.disabled = true;
      say("Sending… (sign in on the draft board tab if it asks)");
      var tries = 0;
      var onMsg = function (e) {
        if (e.origin !== SITE || !e.data || e.data.type !== ${JSON.stringify(RECEIVED_TYPE)}) return;
        clearInterval(timer);
        window.removeEventListener("message", onMsg);
        say("Sent " + e.data.count + " players. Finish the import on the draft board tab.");
      };
      window.addEventListener("message", onMsg);
      var timer = setInterval(function () {
        if (++tries > 180) { clearInterval(timer); send.disabled = false; say("The draft board tab didn't answer. Use Copy data and paste it there."); return; }
        try { w.postMessage({ type: ${JSON.stringify(MESSAGE_TYPE)}, payload: payload }, SITE); } catch (e) { /* tab not ready yet */ }
      }, 1000);
    });
    button("Copy data", function () {
      navigator.clipboard.writeText(JSON.stringify(payload)).then(
        function () { say("Copied. Paste it on the draft board's ESPN page."); },
        function () { say("Couldn't copy; use Send to draft board."); });
    });
    button("Close", close);
  })();
})();`;
}

/** The bookmarklet link's href. */
export function collectorBookmarklet(siteOrigin: string): string {
  return "javascript:" + encodeURIComponent(collectorSource(siteOrigin));
}
