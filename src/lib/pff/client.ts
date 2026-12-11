// Minimal client for PFF's Premium Stats Pro API (https://api.pff.com).
// Contract: https://developer.pff.com/openapi.json
//
// Only the /v2 league-wide position reports are used: one row per player for a
// whole league and season, in a { columns, rows } table. They are slow — 30–60 s
// for a full NCAA season, and PFF's gateway sometimes answers 504 — so callers
// fetch one report at a time and retry; see sync.ts.
//
// No Next.js or "@/" imports, so this runs outside the app too.

const BASE = "https://api.pff.com";

export type PffRow = Record<string, unknown> & {
  playerId: number;
  player: string;
  position: string;
};

export interface PffReport {
  report: string;
  season: number;
  rows: PffRow[];
}

export class PffApiError extends Error {
  constructor(message: string, readonly status: number, readonly retryable: boolean) {
    super(message);
  }
}

function apiKey(): string {
  const key = process.env.PFF_API_KEY?.trim();
  if (!key) throw new PffApiError("PFF_API_KEY is not configured.", 0, false);
  return key;
}

/**
 * Splits PFF only serves from its original /v1 leaderboards (snake_case rows).
 * Restricted to FBS + FCS, the programmes draft prospects come from.
 */
const V1_FACETS: Record<string, string> = {
  "coverage-scheme": "/v1/facet/defense/coverage_scheme",
  "receiving-scheme": "/v1/facet/receiving/scheme",
};

const camel = (k: string) => k.replace(/_([a-z0-9])/g, (_, c: string) => c.toUpperCase());

/** v1 rows → the v2 shape: camelCase keys, `playerId` instead of `player_id`. */
function normalizeV1(row: Record<string, unknown>): PffRow {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(row)) out[camel(k)] = v;
  return out as PffRow;
}

/** One league-wide report for one NCAA season (regular season + playoffs). */
export async function fetchPositionReport(report: string, season: number, timeoutMs = 240_000): Promise<PffReport> {
  const v1 = V1_FACETS[report];
  const url = v1
    ? `${BASE}${v1}?league=ncaa&season=${season}&division=fbs,fcs`
    : `${BASE}/v2/ncaa/positions/reports/${encodeURIComponent(report)}?season=${season}&weekGroup=REGPO`;
  let res: Response;
  try {
    res = await fetch(url, {
      headers: { Authorization: `Bearer ${apiKey()}`, Accept: "application/json" },
      cache: "no-store",
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (e) {
    if (e instanceof PffApiError) throw e;
    const timedOut = e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError");
    throw new PffApiError(timedOut ? "PFF did not answer in time." : `Could not reach PFF: ${String(e)}`, 0, true);
  }

  const text = await res.text();
  if (!res.ok) {
    // Errors are { error: { code, message, request_id } }, except gateway pages.
    let detail = text.slice(0, 200);
    try {
      const body = JSON.parse(text) as { error?: { code?: string; message?: string } };
      if (body.error) detail = `${body.error.code}: ${body.error.message}`;
    } catch { /* HTML gateway page */ }
    const retryable = res.status === 429 || res.status >= 500;
    const hint = res.status === 401 ? " Check PFF_API_KEY." : "";
    throw new PffApiError(`PFF ${report} ${season}: HTTP ${res.status} ${detail}${hint}`, res.status, retryable);
  }

  const body = JSON.parse(text) as Record<string, unknown>;
  if (v1) {
    // v1 wraps its rows in one array-valued key (e.g. "coverage_scheme").
    const list = Object.values(body).find(Array.isArray) as Record<string, unknown>[] | undefined;
    return { report, season, rows: (list ?? []).map(normalizeV1) };
  }
  return { report, season, rows: Array.isArray(body.rows) ? (body.rows as PffRow[]) : [] };
}
