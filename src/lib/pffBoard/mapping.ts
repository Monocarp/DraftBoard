// PFF Big Board collector: what the collector sends, how it is cleaned, and how
// a collected player becomes a row for the existing "pff_big_board" importer
// (the same columns as the PFF Big Board spreadsheet upload).
//
// Data comes from the two requests pff.com's Big Board page makes itself:
//   /api/college/big_board?season=YYYY&version=5   → the ranked list
//   /api/college/big_board/player?player_id=N&season=YYYY → one player's modal
// The modal's scouting report is in `deep_analysis` (and `traits`). Its exact
// field names are only visible to signed-in subscribers, so the extraction
// below matches keys by meaning (bottom line / pros / cons / shades of) and the
// review report lists every key seen — check it after the first run.

export interface BoardEntry {
  pffId: number;
  rank: number;
  previousRank: number | null;
  name: string;
  position: string;
  college: string;
  classYear: string;
  height: string;
  weight: string;
  age: string;
  analysis: string; // the short blurb shown on the board itself
  grade: number | null; // latest-season overall grade shown on the board
}

export interface CollectedProfile extends BoardEntry {
  dob: string;
  deepAnalysis: unknown;
  traits: unknown;
}

const MAX_TEXT = 20000;
const MAX_JSON = 60000;

const str = (v: unknown, max = 200) =>
  (typeof v === "string" ? v : typeof v === "number" ? String(v) : "").replace(/\s+/g, " ").trim().slice(0, max);
/** Like str, but keeps paragraph breaks. */
const para = (v: unknown, max: number) =>
  (typeof v === "string" ? v : "").replace(/\r/g, "").split(/\n\s*\n/).map((p) => p.replace(/\s+/g, " ").trim())
    .filter(Boolean).join("\n\n").slice(0, max);
const int = (v: unknown) => (typeof v === "number" && Number.isInteger(v) ? v : typeof v === "string" && /^\d+$/.test(v) ? Number(v) : null);
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);

/** Keep JSON only if it is a plain object/array of bounded size. */
function boundedJson(v: unknown): unknown {
  if (v == null || typeof v !== "object") return null;
  try {
    const s = JSON.stringify(v);
    return s.length <= MAX_JSON ? JSON.parse(s) : null;
  } catch {
    return null;
  }
}

export function sanitizeEntry(raw: unknown): BoardEntry | null {
  const r = (raw ?? {}) as Record<string, unknown>;
  const pffId = int(r.pffId);
  const rank = int(r.rank);
  const name = str(r.name, 120);
  if (!pffId || !rank || !name) return null;
  return {
    pffId,
    rank,
    previousRank: int(r.previousRank),
    name,
    position: str(r.position, 10).toUpperCase(),
    college: str(r.college, 80),
    classYear: str(r.classYear, 20),
    height: str(r.height, 20),
    weight: str(r.weight, 10),
    age: str(r.age, 10),
    analysis: para(r.analysis, MAX_TEXT),
    grade: num(r.grade),
  };
}

export function sanitizeProfile(raw: unknown): CollectedProfile | null {
  const entry = sanitizeEntry(raw);
  if (!entry) return null;
  const r = raw as Record<string, unknown>;
  return { ...entry, dob: str(r.dob, 20), deepAnalysis: boundedJson(r.deepAnalysis), traits: boundedJson(r.traits) };
}

// ─── Scouting report extraction ─────────────────────────────────────────────

const stripHtml = (s: string) =>
  s.replace(/<\s*(br|\/p|\/li)\s*\/?>/gi, "\n").replace(/<[^>]+>/g, "").replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;|&rsquo;/g, "'").replace(/[ \t]+/g, " ")
    .split("\n").map((l) => l.trim()).filter(Boolean).join("\n");

const TEXT_KEYS = ["text", "value", "description", "content", "body", "analysis", "label", "name", "title"];

/** Flatten a string, list, or { text | value | ... } object into lines of text. */
function toLines(v: unknown, depth = 0): string[] {
  if (v == null || depth > 4) return [];
  if (typeof v === "string") { const t = stripHtml(v); return t && t !== "—" && t !== "-" ? [t] : []; }
  if (typeof v === "number") return [String(v)];
  if (Array.isArray(v)) return v.flatMap((x) => toLines(x, depth + 1));
  if (typeof v === "object") {
    const o = v as Record<string, unknown>;
    for (const k of TEXT_KEYS) if (typeof o[k] === "string" && o[k]) return toLines(o[k], depth + 1);
    return [];
  }
  return [];
}

type Slot = "bottomLine" | "summary" | "pros" | "cons" | "comp";
const SLOT_PATTERNS: [Slot, RegExp][] = [
  ["bottomLine", /bottom.?line/i],
  ["comp", /shade|comp|comparison|similar/i],
  ["cons", /\bcons?\b|weakness|concern|negative/i],
  ["pros", /\bpros?\b|strength|positive/i],
  ["summary", /summary|overview|first.?look|scouting|report/i],
];

export interface Scouting {
  bottomLine: string;
  summary: string;
  pros: string[];
  cons: string[];
  comp: string;
  /** Every key found under deep_analysis.fields and traits, for the review report. */
  keys: string[];
}

export function extractScouting(p: CollectedProfile): Scouting {
  const out: Scouting = { bottomLine: "", summary: "", pros: [], cons: [], comp: "", keys: [] };
  const deep = (p.deepAnalysis && typeof p.deepAnalysis === "object" ? p.deepAnalysis : {}) as Record<string, unknown>;
  const fields = (deep.fields && typeof deep.fields === "object" ? deep.fields : {}) as Record<string, unknown>;
  const traits = (p.traits && typeof p.traits === "object" ? p.traits : {}) as Record<string, unknown>;

  for (const [source, obj] of [["fields", fields], ["traits", traits]] as const) {
    for (const [key, value] of Object.entries(obj)) {
      out.keys.push(`${source}.${key}`);
      const slot = SLOT_PATTERNS.find(([, re]) => re.test(key))?.[0];
      const lines = toLines(value);
      if (!slot || !lines.length) continue;
      if (slot === "pros" || slot === "cons") { if (!out[slot].length) out[slot] = lines; }
      else if (!out[slot]) out[slot] = lines.join(slot === "comp" ? ", " : "\n\n");
    }
  }

  const deepText = toLines(deep.analysis).join("\n\n");
  if (!out.summary && deepText) out.summary = deepText;
  // The board's own blurb: the summary if the modal had none, otherwise the bottom line.
  if (p.analysis) {
    if (!out.summary) out.summary = p.analysis;
    else if (!out.bottomLine && p.analysis !== out.summary) out.bottomLine = p.analysis;
  }
  return out;
}

const bullets = (items: string[]) => items.map((t) => `• ${t}`).join("\n");

/** One row for importData("pff_big_board", ...), keyed by the importer's column names. */
export function toImportRow(p: CollectedProfile, boardName: string, playerId: string): Record<string, string> {
  const s = extractScouting(p);
  return {
    player_id: playerId,
    player_name: boardName,
    rank: String(p.rank),
    position: p.position,
    college: p.college,
    height: p.height,
    weight: p.weight,
    year: p.classYear,
    age: p.age,
    bottom_line: s.bottomLine,
    summary: s.summary,
    pros: bullets(s.pros),
    cons: bullets(s.cons),
    player_comp: s.comp,
  };
}

/** The importer's mapping: every column maps to itself. */
export const IDENTITY_MAPPING: Record<string, string> = Object.fromEntries(
  ["player_id", "player_name", "rank", "position", "college", "height", "weight", "year", "age", "bottom_line", "summary", "pros", "cons", "player_comp"]
    .map((k) => [k, k]),
);

// ─── Review report ──────────────────────────────────────────────────────────

export interface BoardReport {
  expected: number;
  received: number;
  withBottomLine: number;
  withSummary: number;
  withPros: number;
  withCons: number;
  withComp: number;
  /** Players whose modal had no scouting report at all (signed out, or not written yet). */
  noDeepAnalysis: number;
  keys: { key: string; count: number }[];
  positions: Record<string, number>;
}

export function computeReport(profiles: CollectedProfile[], expected: number): BoardReport {
  const r: BoardReport = {
    expected, received: profiles.length, withBottomLine: 0, withSummary: 0, withPros: 0, withCons: 0, withComp: 0,
    noDeepAnalysis: 0, keys: [], positions: {},
  };
  const keyCounts = new Map<string, number>();
  for (const p of profiles) {
    const s = extractScouting(p);
    if (s.bottomLine) r.withBottomLine++;
    if (s.summary) r.withSummary++;
    if (s.pros.length) r.withPros++;
    if (s.cons.length) r.withCons++;
    if (s.comp) r.withComp++;
    const deep = p.deepAnalysis as { fields?: object; analysis?: unknown } | null;
    if (!deep || (!deep.analysis && !Object.keys(deep.fields ?? {}).length)) r.noDeepAnalysis++;
    for (const k of s.keys) keyCounts.set(k, (keyCounts.get(k) ?? 0) + 1);
    r.positions[p.position || "?"] = (r.positions[p.position || "?"] ?? 0) + 1;
  }
  r.keys = [...keyCounts].map(([key, count]) => ({ key, count })).sort((a, b) => b.count - a.count);
  return r;
}
