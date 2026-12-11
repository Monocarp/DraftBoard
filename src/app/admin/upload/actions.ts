"use server";

import { createSupabaseServer } from "@/lib/supabase-server";
import { normalizePosition, RANKING_SOURCES, BIO_SOURCES } from "@/lib/types";
import { normalizeTeam, formatTeamWithTrade, normalizeSourceName } from "@/lib/teams";
import { normalizeCollege, type CollegeCorrectionsCache, type PendingCollegesMap } from "@/lib/normalize-college";
import { revalidatePath } from "next/cache";
import { rankWithinGroup, type ScoreWithPercentile } from "@/lib/pff/percentiles";

// ─── Types ──────────────────────────────────────────────────────────────────

export type DataType =
  | "rankings"
  | "mocks"
  | "source_dates"
  | "pff_scores"
  | "draftbuzz_grades"
  | "athletic_scores"
  | "site_ratings"
  | "nfl_profiles"
  | "bleacher_profiles"
  | "espn_profiles"
  | "bio_data"
  | "pff_big_board"
  | "pff_preseason"
  | "miller_profiles";

export type ColumnMapping = Record<string, string>; // csv_header → db_column

export interface UploadResult {
  success: boolean;
  inserted: number;
  updated: number;
  skipped: number;
  errors: string[];
}

// ─── Helpers ────────────────────────────────────────────────────────────────

function toSlug(name: string) {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/**
 * Normalize a player name before lookup:
 * 1. Strip periods (Jr. → Jr, T.J. → TJ, K.C. → KC)
 * 2. Trim whitespace
 */
function normalizeName(name: string): string {
  return name
    .replace(/\./g, "")     // Remove ALL periods
    .replace(/\s+/g, " ")   // Collapse whitespace
    .trim();
}

/**
 * Strip diacritics for comparison only — never modifies stored data.
 * "Ángel" → "Angel", "Zürich" → "Zurich"
 */
function stripDiacritics(s: string): string {
  return s.normalize("NFD").replace(/\p{M}/gu, "");
}

/**
 * Create a "compact" slug that also strips apostrophes and hyphens
 * for fuzzy matching: "Ja'Kobi" and "JaKobi" both → "jakobi"
 */
function compactSlug(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]/g, ""); // Strip everything non-alphanumeric
}

/**
 * Jaro-Winkler similarity (0.0–1.0). Prefix-sensitive, better than
 * Levenshtein for proper names. No external dependency.
 */
function jaroWinkler(s1: string, s2: string): number {
  if (s1 === s2) return 1.0;
  const len1 = s1.length, len2 = s2.length;
  if (len1 === 0 || len2 === 0) return 0.0;
  const matchDist = Math.max(Math.floor(Math.max(len1, len2) / 2) - 1, 0);
  const s1m = new Array(len1).fill(false);
  const s2m = new Array(len2).fill(false);
  let matches = 0;
  for (let i = 0; i < len1; i++) {
    const lo = Math.max(0, i - matchDist);
    const hi = Math.min(i + matchDist + 1, len2);
    for (let j = lo; j < hi; j++) {
      if (s2m[j] || s1[i] !== s2[j]) continue;
      s1m[i] = s2m[j] = true;
      matches++;
      break;
    }
  }
  if (matches === 0) return 0.0;
  let k = 0, transpositions = 0;
  for (let i = 0; i < len1; i++) {
    if (!s1m[i]) continue;
    while (!s2m[k]) k++;
    if (s1[i] !== s2[k]) transpositions++;
    k++;
  }
  const jaro =
    (matches / len1 + matches / len2 + (matches - transpositions / 2) / matches) / 3;
  let prefix = 0;
  for (let i = 0; i < Math.min(4, len1, len2); i++) {
    if (s1[i] === s2[i]) prefix++; else break;
  }
  return jaro + prefix * 0.1 * (1 - jaro);
}

/**
 * Score how well position + college from the upload row confirm a cache candidate.
 * Position match = 2 pts, college first-word match = 1 pt.
 */
function extrasScore(
  candidate: PlayerCacheEntry,
  extras?: { position?: string; college?: string }
): number {
  let score = 0;
  if (extras?.position && candidate.position) {
    const normIn = normalizePosition(extras.position.trim())?.toUpperCase() ?? "";
    if (normIn && normIn === candidate.position.toUpperCase()) score += 2;
  }
  if (extras?.college && candidate.college) {
    const inFirst = extras.college.trim().split(/\s+/)[0].toLowerCase();
    const candFirst = candidate.college.trim().split(/\s+/)[0].toLowerCase();
    if (inFirst.length > 2 && inFirst === candFirst) score += 1;
  }
  return score;
}

// ─── Player cache + corrections cache (built once per import batch) ─────────

// ─── Player cache + corrections cache (scoped per import batch) ─────────────

interface PlayerCacheEntry {
  id: string;
  slug: string;
  name: string;
  compact: string;    // compact slug for matching
  compactNfd: string; // diacritic-stripped compact slug
  position: string | null;
  college: string | null;
}

export interface ImportCaches {
  playerCache: PlayerCacheEntry[];
  correctionsCache: Map<string, string>;
  pendingVariants: Set<string>; // tracks variants already queued this batch
  draftYear: number;
  collegeCorrections: CollegeCorrectionsCache; // lowercased variant → canonical
  pendingColleges: PendingCollegesMap;         // rawName → source, flushed after each importer
}

/** Build fresh caches for a single import batch. NOT shared across requests. */
export async function buildCaches(
  supabase: Awaited<ReturnType<typeof createSupabaseServer>>,
  draftYear: number,
): Promise<ImportCaches> {
  // Load all players for this draft year
  const PAGE = 1000;
  const playerCache: PlayerCacheEntry[] = [];
  let from = 0;
  while (true) {
    const { data } = await supabase
      .from("players")
      .select("id, slug, name, position, college")
      .eq("draft_year", draftYear)
      .range(from, from + PAGE - 1);
    if (!data || data.length === 0) break;
    for (const p of data) {
      playerCache.push({
        id: p.id,
        slug: p.slug,
        name: p.name,
        compact: compactSlug(p.name),
        compactNfd: compactSlug(stripDiacritics(p.name)),
        position: p.position ?? null,
        college: p.college ?? null,
      });
    }
    if (data.length < PAGE) break;
    from += PAGE;
  }

  // Load all name corrections
  const correctionsCache = new Map<string, string>();
  try {
    const { data } = await supabase
      .from("name_corrections")
      .select("variant_name, canonical_slug")
      .limit(5000);
    if (data) {
      for (const c of data) {
        correctionsCache.set(
          normalizeName(c.variant_name).toLowerCase(),
          c.canonical_slug
        );
      }
    }
  } catch {
    // Table might not exist yet — that's fine
  }

  // Load college corrections
  const collegeCorrections: CollegeCorrectionsCache = new Map();
  try {
    const { data: ccData } = await supabase
      .from("college_corrections")
      .select("variant, canonical")
      .limit(5000);
    if (ccData) {
      for (const cc of ccData) {
        collegeCorrections.set(cc.variant.toLowerCase(), cc.canonical);
      }
    }
  } catch {
    // Table may not exist yet
  }

  return {
    playerCache,
    correctionsCache,
    pendingVariants: new Set<string>(),
    draftYear,
    collegeCorrections,
    pendingColleges: new Map(),
  };
}

/** Flush any pending colleges queued during an import batch to the DB. Best-effort. */
async function flushPendingColleges(
  supabase: Awaited<ReturnType<typeof createSupabaseServer>>,
  pendingColleges: PendingCollegesMap,
): Promise<void> {
  if (pendingColleges.size === 0) return;
  const rows = Array.from(pendingColleges.entries()).map(([raw_name, source]) => ({
    raw_name,
    source: source ?? null,
  }));
  try {
    await supabase
      .from("pending_colleges")
      .upsert(rows, { onConflict: "raw_name", ignoreDuplicates: true });
  } catch {
    // Best-effort
  }
  pendingColleges.clear();
}

/** Look up a player using the full normalization pipeline.
 *  Returns null on miss and queues the name into pending_players for admin review. */
/** The resolved player's own slug, for the slug column of rankings rows. */
function playerSlug(caches: ImportCaches, playerId: string, playerName: string): string {
  return caches.playerCache.find((p) => p.id === playerId)?.slug ?? toSlug(playerName);
}

export async function resolvePlayerId(
  supabase: Awaited<ReturnType<typeof createSupabaseServer>>,
  caches: ImportCaches,
  playerName: string,
  extras?: { position?: string; college?: string; source?: string }
): Promise<string | null> {
  // Step 0: Normalize the input name (strip periods, whitespace)
  const normalized = normalizeName(playerName);
  if (!normalized) return null;

  // Step 1: Check name_corrections table
  const correctionKey = normalized.toLowerCase();
  const correctedSlug = caches.correctionsCache.get(correctionKey);
  if (correctedSlug) {
    const match = caches.playerCache.find((p) => p.slug === correctedSlug);
    if (match) return match.id;
  }

  // Step 2: Exact slug match (from normalized name)
  const slug = toSlug(normalized);
  if (!slug) return null;

  const exactMatch = caches.playerCache.find((p) => p.slug === slug);
  if (exactMatch) return exactMatch.id;

  // Step 3: Compact slug match (strips apostrophes/hyphens + diacritics)
  const compact = compactSlug(normalized);
  const compactNfd = compactSlug(stripDiacritics(normalized));

  const compactCandidates = caches.playerCache.filter(
    (p) => p.compact === compact || p.compactNfd === compactNfd
  );
  if (compactCandidates.length === 1) {
    return compactCandidates[0].id;
  }
  if (compactCandidates.length > 1) {
    // Multiple compact matches (e.g. suffixes like Jr.) — tiebreak by position + college
    const scored = compactCandidates
      .map((p) => ({ p, score: extrasScore(p, extras) }))
      .sort((a, b) => b.score - a.score);
    // Accept only if top candidate has confirmation and clearly leads
    if (scored[0].score > 0 && (scored.length === 1 || scored[0].score > scored[1].score)) {
      return scored[0].p.id;
    }
    // Tied or unconfirmed — fall through rather than guess
  }

  // Step 4: Jaro-Winkler fuzzy match (handles typos like "Walkar" → "Walker")
  // Requires ≥0.92 similarity AND position or college must confirm the match.
  const inputFuzzy = compactNfd;
  let bestSim = 0;
  let bestFuzzy: PlayerCacheEntry | null = null;
  for (const p of caches.playerCache) {
    const sim = jaroWinkler(inputFuzzy, p.compactNfd);
    if (sim > bestSim) { bestSim = sim; bestFuzzy = p; }
  }
  if (bestSim >= 0.92 && bestFuzzy !== null && extrasScore(bestFuzzy, extras) > 0) {
    return bestFuzzy.id;
  }

  // Step 5: No match — queue into pending_players for admin review (no auto-create)
  try {
    const variantKey = normalized.toLowerCase();
    // Only insert if this variant isn't already pending
    if (!caches.pendingVariants.has(variantKey)) {
      caches.pendingVariants.add(variantKey);
      await supabase.from("pending_players").insert({
        variant_name: normalized,
        source: extras?.source ?? null,
        position: normalizePosition(extras?.position ?? null) || null,
        college: extras?.college || null,
        status: "pending",
        draft_year: caches.draftYear,
      });
    }
  } catch {
    // Best-effort — don't fail the whole upload if this insert fails
  }

  return null;
}

// ─── Name Normalization ─────────────────────────────────────────────────────

/** Convert "Bernhard RAIMANN" → "Bernhard Raimann" (title-case ALL-CAPS words, preserve Roman numerals) */
function normalizeCompName(name: string): string {
  const romanNumerals = new Set(["II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X", "JR", "SR"]);
  return name.split(/\s+/).map(word => {
    if (romanNumerals.has(word.toUpperCase())) return word.toUpperCase();
    if (word === word.toUpperCase() && word.length > 1 && /^[A-Z]+$/.test(word)) {
      return word.charAt(0) + word.slice(1).toLowerCase();
    }
    return word;
  }).join(" ");
}

// ─── Height / Weight Normalisation ──────────────────────────────────────────

/**
 * Normalise height from various formats to canonical feet'inches" form.
 * Accepts: 6'1", 6'1, 6-1, 6' 1", 6' 1, 6 1, 73 (raw inches), 6-01, etc.
 * Returns: "6'1\"" or the original string if it can't be parsed.
 */
function normalizeHeight(raw: string): string {
  const s = raw.trim();
  if (!s) return s;

  // Try "feet(sep)inches" patterns: 6'1", 6'1, 6-1, 6' 1", 6-01
  const m = s.match(/^(\d)\s*['’\-]\s*(\d{1,2})\s*["\u201D]?$/);
  if (m) return `${m[1]}'${parseInt(m[2], 10)}\"`;

  // Try "feet space inches" without separator: "6 1" or "6 01"
  const m2 = s.match(/^(\d)\s+(\d{1,2})$/);
  if (m2) return `${m2[1]}'${parseInt(m2[2], 10)}\"`;

  // Raw inches (60-84 range)
  const n = parseInt(s, 10);
  if (!isNaN(n) && n >= 60 && n <= 84 && String(n) === s) {
    const feet = Math.floor(n / 12);
    const inches = n % 12;
    return `${feet}'${inches}\"`;
  }

  // Already in canonical form or unrecognised — return as-is
  return s;
}

/**
 * Normalise weight to a plain number string.
 * Strips " lbs", " lb", "lbs", trailing whitespace.
 */
function normalizeWeight(raw: string): string {
  const s = raw.trim();
  if (!s) return s;
  const cleaned = s.replace(/\s*lbs?\.?\s*$/i, "").trim();
  const n = parseFloat(cleaned);
  if (!isNaN(n)) return String(Math.round(n));
  return s;
}

// ─── Import: Rankings ───────────────────────────────────────────────────────

async function importRankings(
  supabase: Awaited<ReturnType<typeof createSupabaseServer>>,
  caches: ImportCaches,
  rows: Record<string, string>[],
  mapping: ColumnMapping,
  sourceName: string,
  bioPriority?: number,
): Promise<UploadResult> {
  const result: UploadResult = { success: true, inserted: 0, updated: 0, skipped: 0, errors: [] };

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    const playerName = row[mapping["player_name"]];
    const rankRaw = row[mapping["rank"]];

    if (!playerName?.trim()) { result.skipped++; continue; }

    const playerId = await resolvePlayerId(supabase, caches, playerName, {
      position: mapping["position"] ? row[mapping["position"]] : undefined,
      college: mapping["college"] ? row[mapping["college"]] : undefined,
    });

    if (!playerId) {
      result.errors.push(`Row ${i + 1}: Could not resolve player "${playerName}"`);
      result.skipped++;
      continue;
    }

    const slug = playerSlug(caches, playerId, playerName);
    const rankValue = rankRaw ? parseFloat(rankRaw) : null;

    // Only write to rankings / player_rankings if an overall rank is present
    if (rankValue !== null && !isNaN(rankValue)) {
      const { error: rankError } = await supabase
        .from("rankings")
        .upsert({ player_id: playerId, source: sourceName, rank_value: rankValue, slug }, { onConflict: "player_id,source" });
      if (rankError) result.errors.push(`Row ${i + 1}: ${rankError.message}`);
    }

    // If position_rank column is mapped, also write to positional_rankings
    const posRankRaw = mapping["position_rank"] ? row[mapping["position_rank"]] : undefined;
    if (posRankRaw && String(posRankRaw).trim()) {
      const posRankValue = parseFloat(posRankRaw);
      if (!isNaN(posRankValue)) {
        await supabase
          .from("positional_rankings")
          .upsert({ player_id: playerId, source: sourceName, rank_value: posRankValue, slug }, { onConflict: "player_id,source" });
      }
    }

    // Sync to player_rankings when either overall or positional rank is present
    const posRankValueForProfile = posRankRaw && String(posRankRaw).trim() ? String(Math.round(parseFloat(posRankRaw))) : null;
    if (rankValue !== null && !isNaN(rankValue) || posRankValueForProfile !== null) {
      await supabase
        .from("player_rankings")
        .upsert(
          {
            player_id: playerId,
            source: sourceName,
            overall_rank: (rankValue !== null && !isNaN(rankValue)) ? rankValue : null,
            positional_rank: posRankValueForProfile,
          },
          { onConflict: "player_id,source" },
        );
    }

    // Count the row as updated if anything was written
    if (rankValue !== null && !isNaN(rankValue) || posRankValueForProfile !== null) result.updated++;
    else result.skipped++;

    // ── Optional bio fields (height, weight, age, year) ──
    const bioValues: Partial<Record<BioField, string | number | null>> = {};
    const heightRaw = mapping["height"] ? row[mapping["height"]] : undefined;
    const weightRaw = mapping["weight"] ? row[mapping["weight"]] : undefined;
    const ageRaw    = mapping["age"]    ? row[mapping["age"]]    : undefined;
    const yearRaw   = mapping["year"]   ? row[mapping["year"]]   : undefined;

    if (heightRaw?.trim()) bioValues.height = heightRaw.trim();
    if (weightRaw?.trim()) bioValues.weight = weightRaw.trim();
    if (ageRaw?.trim())    bioValues.age    = ageRaw.trim();
    if (yearRaw?.trim())   bioValues.year   = yearRaw.trim();

    if (Object.keys(bioValues).length > 0) {
      await writeBioSources(supabase, playerId, sourceName, bioValues, bioPriority);
    }
  }

  return result;
}

// ─── Import: Positional Rankings ────────────────────────────────────────────

async function importPositionalRankings(
  supabase: Awaited<ReturnType<typeof createSupabaseServer>>,
  caches: ImportCaches,
  rows: Record<string, string>[],
  mapping: ColumnMapping,
  sourceName: string,
): Promise<UploadResult> {
  const result: UploadResult = { success: true, inserted: 0, updated: 0, skipped: 0, errors: [] };

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    const playerName = row[mapping["player_name"]];
    const rankRaw = row[mapping["rank"]];

    if (!playerName?.trim()) { result.skipped++; continue; }

    const playerId = await resolvePlayerId(supabase, caches, playerName, {
      position: mapping["position"] ? row[mapping["position"]] : undefined,
      college: mapping["college"] ? row[mapping["college"]] : undefined,
    });

    if (!playerId) {
      result.errors.push(`Row ${i + 1}: Could not resolve player "${playerName}"`);
      result.skipped++;
      continue;
    }

    const slug = playerSlug(caches, playerId, playerName);
    const rankValue = rankRaw ? parseFloat(rankRaw) : null;

    const { error: posRankError } = await supabase
      .from("positional_rankings")
      .upsert({ player_id: playerId, source: sourceName, rank_value: rankValue, slug }, { onConflict: "player_id,source" });
    if (posRankError) result.errors.push(`Row ${i + 1}: ${posRankError.message}`);
    else result.updated++;

    // Also sync positional_rank to player_rankings so profile pages show it
    const posRankStr = rankValue != null ? String(Math.round(rankValue)) : null;
    const { data: existingPR } = await supabase
      .from("player_rankings")
      .select("id")
      .eq("player_id", playerId)
      .eq("source", sourceName)
      .maybeSingle();

    if (existingPR) {
      await supabase
        .from("player_rankings")
        .update({ positional_rank: posRankStr })
        .eq("id", existingPR.id);
    } else {
      await supabase
        .from("player_rankings")
        .insert({ player_id: playerId, source: sourceName, overall_rank: null, positional_rank: posRankStr });
    }
  }

  return result;
}

// ─── Import: ADP ────────────────────────────────────────────────────────────

async function importADP(
  supabase: Awaited<ReturnType<typeof createSupabaseServer>>,
  caches: ImportCaches,
  rows: Record<string, string>[],
  mapping: ColumnMapping,
  sourceName: string,
): Promise<UploadResult> {
  const result: UploadResult = { success: true, inserted: 0, updated: 0, skipped: 0, errors: [] };

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    const playerName = row[mapping["player_name"]];
    const adpRaw = row[mapping["adp_value"]];

    if (!playerName?.trim()) { result.skipped++; continue; }

    const playerId = await resolvePlayerId(supabase, caches, playerName, {
      position: mapping["position"] ? row[mapping["position"]] : undefined,
      college: mapping["college"] ? row[mapping["college"]] : undefined,
    });

    if (!playerId) {
      result.errors.push(`Row ${i + 1}: Could not resolve player "${playerName}"`);
      result.skipped++;
      continue;
    }

    const adpValue = adpRaw ? parseFloat(adpRaw) : null;

    const { error: adpError } = await supabase
      .from("adp_entries")
      .upsert({ player_id: playerId, source: sourceName, adp_value: adpValue }, { onConflict: "player_id,source" });
    if (adpError) result.errors.push(`Row ${i + 1}: ${adpError.message}`);
    else result.updated++;
  }

  return result;
}

// ─── Import: Mocks ──────────────────────────────────────────────────────────

async function importMocks(
  supabase: Awaited<ReturnType<typeof createSupabaseServer>>,
  caches: ImportCaches,
  rows: Record<string, string>[],
  mapping: ColumnMapping,
  sourceName: string,
): Promise<UploadResult> {
  const result: UploadResult = { success: true, inserted: 0, updated: 0, skipped: 0, errors: [] };

  // Build all new rows first, then delete+insert atomically to avoid partial data loss
  interface MockRow {
    source: string; pick_number: number; team: string;
    player_id: string | null; player_name: string;
    position: string | null; college: string | null;
    draft_year: number;
  }
  const newRows: MockRow[] = [];

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    const pickRaw = row[mapping["pick_number"]];
    const team = row[mapping["team"]];
    const playerName = row[mapping["player_name"]];

    if (!playerName?.trim() || !pickRaw?.trim()) { result.skipped++; continue; }

    const pickNumber = parseInt(pickRaw, 10);
    if (isNaN(pickNumber)) { result.skipped++; continue; }

    const position = mapping["position"] ? row[mapping["position"]] || null : null;
    const collegeRawMock = mapping["college"] ? row[mapping["college"]] || null : null;
    const college = collegeRawMock
      ? normalizeCollege(collegeRawMock, caches.collegeCorrections, caches.pendingColleges, sourceName)
      : null;

    // Use the normalization pipeline to find player ID
    const normalizedName = normalizeName(playerName);
    const playerId = await resolvePlayerId(supabase, caches, playerName, {
      position: position ?? undefined,
      college: college ?? undefined,
    });

    const { team: normalizedTeam, tradeNote } = normalizeTeam(team || "");
    newRows.push({
      source: sourceName,
      pick_number: pickNumber,
      team: formatTeamWithTrade(normalizedTeam, tradeNote),
      player_id: playerId,
      player_name: normalizedName,
      position,
      college,
      draft_year: caches.draftYear,
    });
  }

  // Only delete old data once all new rows are prepared successfully
  if (newRows.length > 0) {
    await supabase.from("mock_picks").delete().eq("source", sourceName).eq("draft_year", caches.draftYear);

    // Insert in batches of 100
    for (let i = 0; i < newRows.length; i += 100) {
      const batch = newRows.slice(i, i + 100);
      const { error } = await supabase.from("mock_picks").insert(batch);
      if (error) result.errors.push(`Batch insert error at row ${i + 1}: ${error.message}`);
      else result.inserted += batch.length;
    }

    // Recompute ADP from all mocks now that this source is updated
    await recomputeADPFromMocks(supabase);
  }

  return result;
}

// ─── Recompute ADP from Mock Picks ──────────────────────────────────────────

/** Recomputes adp_entries from scratch based on all mock_picks.
 *  Per-source ADP = each analyst's pick number for that player.
 *  Consensus ADP (source "Con") = average pick across all mocks.
 *  Called automatically after every mock import or deletion. */
async function recomputeADPFromMocks(
  supabase: Awaited<ReturnType<typeof createSupabaseServer>>,
): Promise<void> {
  const { data: picks } = await supabase
    .from("mock_picks")
    .select("player_id, source, pick_number")
    .not("player_id", "is", null)
    .not("pick_number", "is", null);

  if (!picks?.length) return;

  // Group by player_id
  const byPlayer = new Map<string, { source: string; pick: number }[]>();
  for (const p of picks) {
    if (!byPlayer.has(p.player_id)) byPlayer.set(p.player_id, []);
    byPlayer.get(p.player_id)!.push({ source: p.source, pick: p.pick_number });
  }

  // Build upserts: per-source pick + consensus average
  const upserts: { player_id: string; source: string; adp_value: number }[] = [];
  for (const [playerId, entries] of byPlayer) {
    for (const e of entries) {
      upserts.push({ player_id: playerId, source: e.source, adp_value: e.pick });
    }
    const avg = entries.reduce((s, e) => s + e.pick, 0) / entries.length;
    upserts.push({ player_id: playerId, source: "Con", adp_value: Math.round(avg * 10) / 10 });
  }

  // Upsert in batches of 500
  for (let i = 0; i < upserts.length; i += 500) {
    await supabase
      .from("adp_entries")
      .upsert(upserts.slice(i, i + 500), { onConflict: "player_id,source" });
  }
}

// ─── Import: Source Dates ───────────────────────────────────────────────────

async function importSourceDates(
  supabase: Awaited<ReturnType<typeof createSupabaseServer>>,
  rows: Record<string, string>[],
  mapping: ColumnMapping,
  draftYear: number,
): Promise<UploadResult> {
  const result: UploadResult = { success: true, inserted: 0, updated: 0, skipped: 0, errors: [] };

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    const source = row[mapping["source"]];
    const sourceType = row[mapping["source_type"]];
    const date = row[mapping["date"]];

    if (!source?.trim() || !sourceType?.trim()) { result.skipped++; continue; }

    const { error: sdError } = await supabase
      .from("source_dates")
      .upsert(
        { source: source.trim(), source_type: sourceType.trim(), date: date || null, draft_year: draftYear },
        { onConflict: "source,source_type,draft_year" },
      );
    if (sdError) result.errors.push(`Row ${i + 1}: ${sdError.message}`);
    else result.updated++;
  }

  return result;
}

// ─── PFF Position Config ────────────────────────────────────────────────────
// Maps template display label → PFF_Stats CSV column header, per position group

type PffColumnMapping = [string, string][]; // [templateLabel, csvColumnHeader]

const PFF_POSITION_COLUMNS: Record<string, PffColumnMapping> = {
  CB: [
    ["2025 Grade", "25 Grade"], ["2024 Grade", "24 Grade"], ["2023 Grade", "23 Grade"],
    ["Coverage Grade", "Coverage Grade"], ["Passer Rating", "Passer Rating Against"],
    ["Interceptions", "Interceptions"], ["Forced Incom.", "Forced Incom."],
    ["Forced Inc. Rate", "Forced Incom. Rate"], ["Dropped Picks", "Dropped Picks"],
    ["Completion %", "Completion % Allowed"], ["Man Coverage", "Man Coverage"],
    ["Zone Coverage", "Zone Coverage"], ["% In Man", "Man %"], ["% In Zone", "Zone %"],
    ["Coverage Stops", "Coverage Stops"], ["Tackling", "Tackling Grade"],
    ["Missed Tackles", "Missed Tackles"], ["Missed Tackle Rate", "Missed Tackle Rate"],
    ["Run Def Grade", "Run Def Grade"],
  ],
  SAF: [
    ["2025 Grade", "25 Grade"], ["2024 Grade", "24 Grade"], ["2023 Grade", "23 Grade"],
    ["Coverage Grade", "Coverage Grade"], ["Interceptions", "Interceptions"],
    ["Forced Inc. Rate", "Forced Incom. Rate"], ["Passer Rating Alwd", "Passer Rating Against"],
    ["TD Allowed/Ints", "TD Allowed/Ints"], ["Coverage Stops", "Coverage Stops"],
    ["Run Def Grade", "Run Def Grade"], ["Run Stops", "Run Stops"],
    ["Tackling Grade", "Tackling Grade"], ["Tackles", "Tackles"],
    ["Assisted Tackles", "Assisted Tackles"], ["Missed Tackles", "Missed Tackles"],
    ["Missed Tackle Rate", "Missed Tackle Rate"],
  ],
  DT: [
    ["2025 Grade", "25 Grade"], ["2024 Grade", "24 Grade"], ["2023 Grade", "23 Grade"],
    ["Pass Rush Grade", "Pass Rush Grade"], ["True Pass Rush", "True Pass Rush"],
    ["PR Win Rate", "PR Win Rate"], ["Run Def. Grade", "Run Def Grade"],
    ["Run Stop %", "Run Stop %"], ["Sacks", "Sacks"], ["Hits", "Hits"],
    ["Hurries", "Hurries"], ["Batted Balls", "Batted Balls"],
    ["Forced Fumbles", "Forced Fumbles"], ["Tackling Grade", "Tackling Grade2"],
    ["Missed Tackle Rate", "Missed Tackle Rate2"], ["Total Pressures", "Total Pressures"],
  ],
  EDGE: [
    ["2025 Grade", "25 Grade"], ["2024 Grade", "24 Grade"], ["2023 Grade", "23 Grade"],
    ["Pass Rush Grade", "Pass Rush Grade"], ["True Pass Rush", "True Pass Rush"],
    ["PR Win Rate", "PR Win Rate"], ["Run Def. Grade", "Run Def Grade"],
    ["Run Stop %", "Run Stop %"], ["Sacks", "Sacks"], ["Hits", "Hits"],
    ["Hurries", "Hurries"], ["Batted Balls", "Batted Balls"],
    ["Forced Fumbles", "Forced Fumbles"], ["Tackling Grade", "Tackling Grade2"],
    ["Missed Tackle Rate", "Missed Tackle Rate2"], ["Total Pressures", "Total Pressures"],
  ],
  LB: [
    ["2025 Grade", "25 Grade"], ["2024 Grade", "24 Grade"], ["2023 Grade", "23 Grade"],
    ["Pass Rush Grade", "Pass Rush Grade"], ["Run Def. Grade", "Run Def Grade"],
    ["Run Stop %", "Run Stop %"], ["Tackles", "Tackles"],
    ["Tackling Grade", "Tackling Grade"], ["Missed Tkl Rate", "Missed Tackle Rate"],
    ["ADORT", "Average Depth of Target Coverage"], ["Coverage", "Coverage Grade"],
    ["Coverage Stops", "Coverage Stops"], ["Recs/Tgts", "Receptions/Tgts"],
    ["Completion %", "Completion % Allowed"], ["TD / INT", "TD Allowed/Ints"],
    ["Forced Inc Rate", "Forced Incom. Rate"], ["Pass Rat. All.", "Passer Rating Against"],
  ],
  OL: [
    ["2025 Grade", "25 Grade"], ["2024 Grade", "24 Grade"], ["2023 Grade", "23 Grade"],
    ["Run Block Grade", "Run Block Grade"], ["Pass Block Grade", "Pass Block Grade"],
    ["True Pass Set Grade", "True Pass Set Grade"],
    ["Pass Block Efficiency", "Pass Block Efficiency"],
    ["Zone Grade", "Zone Blocking Grade"], ["Gap Grade", "Gap Blocking Grade"],
    ["Sacks Allowed", "Sacks Allowed"], ["Hits Allowed", "Hits Allowed"],
    ["Hurries Allowed", "Hurries Allowed"], ["Pressures Allowed", "Pressures Allowed"],
    ["Penalties", "Penalties"],
  ],
  OT: [
    ["2025 Grade", "25 Grade"], ["2024 Grade", "24 Grade"], ["2023 Grade", "23 Grade"],
    ["Run Block Grade", "Run Block Grade"], ["Pass Block Grade", "Pass Block Grade"],
    ["True Pass Set Grade", "True Pass Set Grade"],
    ["Pass Block Efficiency", "Pass Block Efficiency"],
    ["Zone Grade", "Zone Blocking Grade"], ["Gap Grade", "Gap Blocking Grade"],
    ["Sacks Allowed", "Sacks Allowed"], ["Hits Allowed", "Hits Allowed"],
    ["Hurries Allowed", "Hurries Allowed"], ["Pressures Allowed", "Pressures Allowed"],
    ["Penalties", "Penalties"],
  ],
  IOL: [
    ["2025 Grade", "25 Grade"], ["2024 Grade", "24 Grade"], ["2023 Grade", "23 Grade"],
    ["Run Block Grade", "Run Block Grade"], ["Pass Block Grade", "Pass Block Grade"],
    ["True Pass Set Grade", "True Pass Set Grade"],
    ["Pass Block Efficiency", "Pass Block Efficiency"],
    ["Zone Grade", "Zone Blocking Grade"], ["Gap Grade", "Gap Blocking Grade"],
    ["Sacks Allowed", "Sacks Allowed"], ["Hits Allowed", "Hits Allowed"],
    ["Hurries Allowed", "Hurries Allowed"], ["Pressures Allowed", "Pressures Allowed"],
    ["Penalties", "Penalties"],
  ],
  QB: [
    ["2025 Grade", "25 Grade"], ["2024 Grade", "24 Grade"], ["2023 Grade", "23 Grade"],
    ["Passing Grade", "Passing Grade"], ["Intermediate Grade", "Intermediate Passing Grade"],
    ["Deep Grade", "Deep Passing Grade"], ["No Pressure Grade", "No Pressure Grade"],
    ["Pressure Grade", "Pressure Grade"], ["Adjusted Comp %", "Adjusted Comp %"],
    ["Average DOT", "Passing Average Depth of Target"],
    ["Big Time Throw", "Big Time Throw"], ["TO Worthy Plays", "TO Worthy Plays"],
    ["Pressure to Sack", "Pressure to Sack"], ["Avg Time to Throw", "Avg Time to Throw"],
    ["Deep Yards", "Deep Yards Thrown"], ["Screen Yards", "Screen Yards Thrown"],
    ["Touchdowns", "Touchdowns Thrown"], ["NFL Passer Rating", "NFL Passer Rating"],
  ],
  RB: [
    ["2025 Grade", "25 Grade"], ["2024 Grade", "24 Grade"], ["2023 Grade", "23 Grade"],
    ["Rushing Grade", "Rushing Grade"], ["Zone Grade", "Zone Grade Rushing"],
    ["Gap Grade", "Gap Grade Rushing"], ["Elusiveness", "Elusiveness"],
    ["YAC per Att.", "YAC per Rush Att"], ["Missed Tkls For", "Missed Tkls Forced Rushing"],
    ["Runs of 15+", "Runs of 15+"], ["Yds per RR", "Yards/ Routes Run"],
    ["Breakaway %", "Breakaway Percentage"], ["Drops", "Drop %"],
    ["Explosive Runs(?)", "Explosive"], ["Fumbles", "Fumbles"],
    ["Ball Security Grade", "Ball Security"], ["Pass Block Grade", "Pass Block Grade"],
    ["Touchdowns", "Rushing Touchdowns"], ["Receiving Grade", "Receiving Grade"],
  ],
  WR: [
    ["2025 Grade", "25 Grade"], ["2024 Grade", "24 Grade"], ["2023 Grade", "23 Grade"],
    ["Receiving Grade", "Receiving Grade"], ["Yards/ Routes Run", "Yards/ Routes Run"],
    ["Drop %", "Drop %"], ["Contested Catch", "CCR"], ["Grade vs Man", "Grade vs Man"],
    ["YAC/Reception", "YAC/Reception"],
    ["Missed Tkls Forced", "Receving Missed Tkls Forced"],
    ["ADOT", "Receiving Average Depth of Target"],
    ["Deep Yards", "Deep Yards Receiving"], ["Touchdowns", "Touchdowns Caught"],
    ["Elusiveness", "Elusiveness"],
  ],
  TE: [
    ["2025 Grade", "25 Grade"], ["2024 Grade", "24 Grade"], ["2023 Grade", "23 Grade"],
    ["Receiving Grade", "Receiving Grade"], ["Drop %", "Drop %"],
    ["Cont. Catch Ratio", "CCR"], ["Yards Per Route Run", "Yards/ Routes Run"],
    ["YAC Per Reception", "YAC/Reception"],
    ["Missed Tkles Forced", "Receving Missed Tkls Forced"],
    ["Pass Block Grade", "Pass Block Grade"], ["Run Block Grade", "Run Block Grade"],
    ["Touchdowns", "Touchdowns Caught"],
  ],
};

// Alignment column mapping per position group
const ALIGNMENT_COLUMNS: Record<string, [string, string, string][]> = {
  // [templateLabel, csvCol_2025, csvCol_Career]
  CB: [
    ["D-Line", "Coverage D-Line Allignment", "Coverage Career D-Line Allignment"],
    ["Slot", "Coverage Slot Allignment", "Coverage Career Slot Allignment"],
    ["Corner", "Coverage Corner Allignment", "Coverage Career Corner Allignment"],
    ["Box", "Coverage Box Allignment", "Coverage Career Box Allignment"],
    ["Deep", "Coverage Deep Allignment", "Coverage Career Deep Allignment"],
  ],
  SAF: [
    ["Slot", "Coverage Slot Allignment", "Coverage Career Slot Allignment"],
    ["Box", "Coverage Box Allignment", "Coverage Career Box Allignment"],
    ["Corner", "Coverage Corner Allignment", "Coverage Career Corner Allignment"],
    ["Deep", "Coverage Deep Allignment", "Coverage Career Deep Allignment"],
  ],
  LB: [
    ["D-Line", "Coverage D-Line Allignment", "Coverage Career D-Line Allignment"],
    ["Slot", "Coverage Slot Allignment", "Coverage Career Slot Allignment"],
    ["Corner", "Coverage Corner Allignment", "Coverage Career Corner Allignment"],
    ["Box", "Coverage Box Allignment", "Coverage Career Box Allignment"],
    ["Deep", "Coverage Deep Allignment", "Coverage Career Deep Allignment"],
  ],
  DT: [
    ["A GAP", "Dline A Gap Allignment", "Dline Career A Gap Allignment"],
    ["B GAP", "Dline B Gap Allignment", "Dline Career B Gap Allignment"],
    ["Over Tackle", "Dline Over Tackle Allignment", "Dline Career Over Tackle Allignment"],
    ["Outside Tkl", "Dline Outside Tackle Allignment", "Dline Career Outside Tackle Allignment"],
    ["Off Ball", "Dline Off Ball Allignment", "Dline Career Offball Allignment"],
  ],
  EDGE: [
    ["A GAP", "Dline A Gap Allignment", "Dline Career A Gap Allignment"],
    ["B GAP", "Dline B Gap Allignment", "Dline Career B Gap Allignment"],
    ["Over Tackle", "Dline Over Tackle Allignment", "Dline Career Over Tackle Allignment"],
    ["Outside Tkl", "Dline Outside Tackle Allignment", "Dline Career Outside Tackle Allignment"],
    ["Off Ball", "Dline Off Ball Allignment", "Dline Career Offball Allignment"],
  ],
  OL: [
    ["LT", "LT Snaps", "Career LT Snaps"],
    ["LG", "LG Snaps", "Career LG Snaps"],
    ["C", "C Snaps", "Career C Snaps"],
    ["RG", "RG Snaps", "Career RG Snaps"],
    ["RT", "RT Snaps", "Career RT Snaps"],
  ],
  OT: [
    ["LT", "LT Snaps", "Career LT Snaps"],
    ["LG", "LG Snaps", "Career LG Snaps"],
    ["C", "C Snaps", "Career C Snaps"],
    ["RG", "RG Snaps", "Career RG Snaps"],
    ["RT", "RT Snaps", "Career RT Snaps"],
  ],
  IOL: [
    ["LT", "LT Snaps", "Career LT Snaps"],
    ["LG", "LG Snaps", "Career LG Snaps"],
    ["C", "C Snaps", "Career C Snaps"],
    ["RG", "RG Snaps", "Career RG Snaps"],
    ["RT", "RT Snaps", "Career RT Snaps"],
  ],
  WR: [
    ["Slot", "Slot Snaps", "Career Slot Snaps"],
    ["Wide", "Wide Snaps", "Career Wide Snaps"],
  ],
  TE: [
    ["Slot Snaps", "Slot Snaps", "Career Slot Snaps"],
    ["Inline Snaps", "Inline Snaps", "Inline Snaps"],
  ],
};

// DraftBuzz grade column names per position (CSV header → display label)
const DRAFTBUZZ_GRADE_COLUMNS: Record<string, [string, string][]> = {
  // [csvHeader, displayLabel]
  // csvHeaders use snake_case from the Excel workbook; flexGet() handles
  // the Title Case variants ("Pass Rush", "Run Defense", etc.) from CSV exports.
  CB: [
    ["qbr", "QBR Allowed"], ["Tackling", "Tackling"], ["Run_Defense", "Run Defense"],
    ["Coverage", "Cov Grade"], ["Zone", "Zone Coverage"], ["Man_Press", "Man/Press"],
  ],
  SAF: [
    ["qbr", "QBR When Targeted"], ["Tackling", "Tackling"], ["Run_Defense", "Run Defense"],
    ["Coverage", "Coverage Grade"], ["Zone", "Zone Coverage"], ["Man_Press", "Man/Press"],
  ],
  DT: [["Tackling", "Tackling"], ["Pass_Rush", "Pass Rush"], ["Run_Defense", "Run Defense"]],
  EDGE: [["Tackling", "Tackling"], ["Pass_Rush", "Pass Rush"], ["Run_Defense", "Run Defense"]],
  DL: [["Tackling", "Tackling"], ["Pass_Rush", "Pass Rush"], ["Run_Defense", "Run Defense"]],
  LB: [
    ["Tackling", "Tackling"], ["Pass_Rush", "Pass Rush"],
    ["Run_Defense", "Run Defense"], ["Coverage", "Coverage"],
  ],
  OL: [["Pass_Blocking", "Pass Blocking Grade"], ["Run_Blocking", "Run Blocking Grade"]],
  OT: [["Pass_Blocking", "Pass Blocking Grade"], ["Run_Blocking", "Run Blocking Grade"]],
  IOL: [["Pass_Blocking", "Pass Blocking Grade"], ["Run_Blocking", "Run Blocking Grade"]],
  QB: [
    ["short_passing", "Short Passing"], ["med_passing", "Medium Passing"],
    ["long_passing", "Long Passing"], ["rush_scramble", "Rush/Scramble"],
  ],
  RB: [
    ["Rushing", "Rushing Grade"], ["Break_Tackles", "Break Tackles"],
    ["Receiving_Hands", "Receiving/Hands"], ["Pass_Blocking", "Pass Blocking"],
    ["Run_Blocking", "Run Blocking"],
  ],
  WR: [
    ["qbr", "QBR When Tgtd"], ["Hands", "Hands"], ["Short_Receiving", "Short Receiving"],
    ["Intermediate_Routes", "Med Routes"], ["Deep_Threat", "Deep Threat"],
    ["Blocking", "Blocking"],
  ],
  TE: [
    ["qbr", "QBR When Tgtd"], ["Hands", "Hands"], ["Short_Receiving", "Short Receiving"],
    ["Intermediate_Routes", "Intermediate Routes"], ["Deep_Threat", "Deep Threat"],
    ["Blocking", "Blocking"],
  ],
};

// Map DB sheet name suffix → position group (for auto-detection)
const DB_SHEET_POSITION_MAP: Record<string, string[]> = {
  CB: ["CB"],
  DL: ["DT", "EDGE", "DL"],
  LB: ["LB"],
  OL: ["OL", "OT", "IOL"],
  QB: ["QB"],
  RB: ["RB"],
  SAF: ["SAF"],
  TE: ["TE"],
  WR: ["WR"],
};

/** Normalize position string for PFF template lookup.
 *  Maps to PFF template keys: CB, SAF, DT, EDGE, LB, OL, OT, IOL, QB, RB, WR, TE */
function normalizePffPosition(pos: string): string {
  const p = pos.trim().toUpperCase().replace(/\//g, "");
  if (["DE", "ED", "EDGE", "DEED", "DLED", "LBED"].includes(p)) return "EDGE";
  if (["IDL", "DT", "NT", "DI", "DL"].includes(p)) return "DT";
  if (["S", "FS", "SS", "SAF"].includes(p)) return "SAF";
  if (["OG", "G", "C", "IOL"].includes(p)) return "IOL";
  if (["OT", "T"].includes(p)) return "OT";
  if (["ILB", "MLB"].includes(p)) return "LB";
  if (["HB", "FB"].includes(p)) return "RB";
  return p;
}

/**
 * Ensure a player's overview is non-empty so they appear as "having a profile".
 * Seeds overview with basic bio from top-level columns if currently empty.
 * Returns the (possibly seeded) overview merged with any new keys.
 */
async function ensureOverviewSeeded(
  supabase: Awaited<ReturnType<typeof createSupabaseServer>>,
  playerId: string,
  existingOverview: Record<string, unknown> | null,
  newOverviewKeys?: Record<string, string | null>,
): Promise<Record<string, unknown>> {
  const existing = existingOverview || {};
  const merged = { ...existing, ...(newOverviewKeys || {}) };

  // If overview is already populated, just merge
  if (Object.keys(existing).length > 0) return merged;

  // Overview is empty — seed it from top-level player columns
  const { data: player } = await supabase
    .from("players")
    .select("position, college, height, weight, age, dob, year, games, snaps, projected_round")
    .eq("id", playerId)
    .single();

  if (player) {
    if (player.position && !merged["POS"]) merged["POS"] = player.position;
    if (player.college && !merged["College"]) merged["College"] = player.college;
    if (player.height && !merged["Height"]) merged["Height"] = player.height;
    if (player.weight && !merged["Weight"]) merged["Weight"] = String(player.weight);
    if (player.age && !merged["Age"]) merged["Age"] = String(player.age);
    if (player.dob && !merged["DOB"]) merged["DOB"] = player.dob;
    if (player.year && !merged["Year"]) merged["Year"] = player.year;
    if (player.games && !merged["Games"]) merged["Games"] = String(player.games);
    if (player.snaps && !merged["Snaps"]) merged["Snaps"] = String(player.snaps);
    if (player.projected_round && !merged["Prj. Rd"]) merged["Prj. Rd"] = player.projected_round;
  }

  return merged;
}

// ─── Bio Source Priority Resolution ─────────────────────────────────────────

/**
 * Map user-typed source names to canonical internal keys.
 * Prevents duplicates like "PFF" vs "pff", "NFL.com" vs "nfl_com", etc.
 */
const BIO_SOURCE_ALIASES: Record<string, string> = {
  pff: "pff",
  "pff scores": "pff",
  draftbuzz: "draftbuzz",
  "draft buzz": "draftbuzz",
  "nfl.com": "nfl_com",
  nfl: "nfl_com",
  nfl_com: "nfl_com",
  manual: "manual",
  site_ratings: "site_ratings",
  "site ratings": "site_ratings",
  cbs: "cbs",
  "cbs sports": "cbs",
  espn: "espn",
  "pff big board": "pff",
  "pff_big_board": "pff",
};

function normalizeBioSourceKey(source: string): string {
  const lower = source.trim().toLowerCase();
  return BIO_SOURCE_ALIASES[lower] ?? source;
}

/**
 * Default source priorities for bio fields (higher = higher priority).
 * These apply when no explicit __priority is stored in bio_sources.
 * Rankings-upload sources get their priority from the upload form.
 */
const DEFAULT_SOURCE_PRIORITY: Record<string, number> = {
  manual: 0,
  draftbuzz: 1,
  cbs: 2,
  nfl_com: 2,
  site_ratings: 3,
  pff: 4,
};

/** The bio fields we track per-source */
type BioField = "age" | "dob" | "games" | "snaps" | "height" | "weight" | "year" | "position" | "college" | "projected_round";

const BIO_FIELDS: BioField[] = [
  "age", "dob", "games", "snaps", "height", "weight",
  "year", "position", "college", "projected_round",
];

/**
 * Write bio values to `bio_sources` under a source key, then resolve
 * the best value per field to top-level columns.
 *
 * Priority is determined by:
 *   1. Explicit `__priority` stored in bio_sources[source]
 *   2. DEFAULT_SOURCE_PRIORITY lookup
 *   3. Fallback 0
 *
 * Height and weight are normalised before storage.
 *
 * @param supabase   - Supabase client
 * @param playerId   - Player UUID
 * @param source     - Source key (e.g. "pff", "draftbuzz")
 * @param values     - Map of bio field → value from this source
 * @param priority   - Optional explicit priority (stored as __priority)
 * @returns          - Array of conflict descriptions if upload data conflicts with curated locked values
 */
async function writeBioSources(
  supabase: Awaited<ReturnType<typeof createSupabaseServer>>,
  playerId: string,
  source: string,
  values: Partial<Record<BioField, string | number | null>>,
  priority?: number,
): Promise<string[]> {
  const conflicts: string[] = [];
  // Normalize source key to prevent case-variant duplicates
  const srcKey = normalizeBioSourceKey(source);

  // Filter out null/empty values & normalise height/weight
  const clean: Record<string, string | number> = {};
  for (const [k, v] of Object.entries(values)) {
    if (v !== null && v !== undefined && v !== "" && v !== "#N/A") {
      let val: string | number = v;
      if (k === "height" && typeof val === "string") val = normalizeHeight(val);
      if (k === "weight" && typeof val === "string") val = normalizeWeight(val);
      clean[k] = val;
    }
  }
  if (Object.keys(clean).length === 0) return conflicts;

  // Fetch existing bio_sources
  const { data: existing } = await supabase
    .from("players")
    .select("bio_sources")
    .eq("id", playerId)
    .single();

  const bioSources: Record<string, Record<string, string | number>> =
    (existing?.bio_sources as Record<string, Record<string, string | number>>) || {};

  // Merge this source's values
  bioSources[srcKey] = { ...(bioSources[srcKey] || {}), ...clean };

  // Store explicit priority if provided
  if (priority !== undefined) {
    bioSources[srcKey].__priority = priority;
  }

  // Detect conflicts with curated locked values (post-normalization)
  const curatedPos = bioSources["curated"]?.position as string | undefined;
  const curatedCollege = bioSources["curated"]?.college as string | undefined;
  if (srcKey !== "curated") {
    if (curatedPos && clean.position !== undefined && clean.position !== null) {
      const uploadNorm = normalizePosition(String(clean.position)) || String(clean.position);
      if (uploadNorm !== curatedPos) {
        conflicts.push(`position conflict on player ${playerId}: upload "${uploadNorm}" vs curated "${curatedPos}"`);
      }
    }
    if (curatedCollege && clean.college !== undefined && clean.college !== null) {
      const uploadCollege = String(clean.college);
      if (uploadCollege !== curatedCollege) {
        conflicts.push(`college conflict on player ${playerId}: upload "${uploadCollege}" vs curated "${curatedCollege}"`);
      }
    }
  }

  // Helper: get priority for a source
  const getPriority = (src: string): number => {
    const stored = bioSources[src]?.__priority;
    if (typeof stored === "number") return stored;
    return DEFAULT_SOURCE_PRIORITY[src] ?? 0;
  };

  // Resolve best value per field
  const resolved: Record<string, string | number | null> = {};
  for (const field of BIO_FIELDS) {
    let bestValue: string | number | null = null;
    let bestPriority = -1;

    for (const [src, vals] of Object.entries(bioSources)) {
      if (vals[field] !== undefined && vals[field] !== null) {
        const p = getPriority(src);
        if (p > bestPriority) {
          bestPriority = p;
          bestValue = vals[field];
        }
      }
    }

    if (bestValue !== null) {
      resolved[field] = bestValue;
    }
  }

  // Build update for top-level columns
  const updateData: Record<string, unknown> = { bio_sources: bioSources };

  if (resolved.age !== undefined) {
    const n = typeof resolved.age === "number" ? resolved.age : parseFloat(String(resolved.age));
    if (!isNaN(n)) updateData.age = n;
  }
  if (resolved.dob !== undefined) updateData.dob = String(resolved.dob);
  if (resolved.games !== undefined) {
    const n = typeof resolved.games === "number" ? resolved.games : parseInt(String(resolved.games), 10);
    if (!isNaN(n)) updateData.games = n;
  }
  if (resolved.snaps !== undefined) {
    const n = typeof resolved.snaps === "number" ? resolved.snaps : parseInt(String(resolved.snaps), 10);
    if (!isNaN(n)) updateData.snaps = n;
  }
  if (resolved.height !== undefined) updateData.height = String(resolved.height);
  if (resolved.weight !== undefined) updateData.weight = String(resolved.weight);
  if (resolved.year !== undefined) updateData.year = String(resolved.year);
  if (resolved.position !== undefined) updateData.position = normalizePosition(String(resolved.position)) || String(resolved.position);
  if (resolved.college !== undefined) updateData.college = String(resolved.college);
  if (resolved.projected_round !== undefined) updateData.projected_round = String(resolved.projected_round);

  const { error: updateError } = await supabase
    .from("players")
    .update(updateData)
    .eq("id", playerId);

  if (updateError) {
    console.error(`writeBioSources failed for player ${playerId}:`, updateError.message);
  }
  return conflicts;
}

// ─── Import: PFF Scores ─────────────────────────────────────────────────────

async function importPFFScores(
  supabase: Awaited<ReturnType<typeof createSupabaseServer>>,
  caches: ImportCaches,
  rows: Record<string, string>[],
  mapping: ColumnMapping,
): Promise<UploadResult> {
  const result: UploadResult = { success: true, inserted: 0, updated: 0, skipped: 0, errors: [] };

  // Phase 1: Extract raw values per player
  interface PlayerPffRow {
    playerId: string;
    position: string;
    pffScores: Record<string, string>;
    alignments: Record<string, { "2025": number | null; career: number | null }>;
    overview: Record<string, string | null>;
  }
  const playerRows: PlayerPffRow[] = [];

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    const playerName = row[mapping["player_name"]];
    const rawPos = row[mapping["position"]] || "";

    if (!playerName?.trim()) { result.skipped++; continue; }

    const pos = normalizePffPosition(rawPos);
    if (!pos || pos === "TBD") {
      // No position assigned yet — can't determine which metrics to extract
      result.skipped++;
      continue;
    }
    const colMap = PFF_POSITION_COLUMNS[pos];
    if (!colMap) {
      result.errors.push(`Row ${i + 1}: Unknown position "${rawPos}" for "${playerName}"`);
      result.skipped++;
      continue;
    }

    const playerId = await resolvePlayerId(supabase, caches, playerName, { position: rawPos });
    if (!playerId) {
      result.errors.push(`Row ${i + 1}: Could not resolve player "${playerName}"`);
      result.skipped++;
      continue;
    }

    // Extract PFF scores using position-specific column mapping
    const pffScores: Record<string, string> = {};
    for (const [label, csvCol] of colMap) {
      const val = row[csvCol];
      if (val !== undefined && val !== null && val !== "") {
        pffScores[label] = val;
      }
    }

    // Extract alignments
    const alignments: Record<string, { "2025": number | null; career: number | null }> = {};
    const alignCols = ALIGNMENT_COLUMNS[pos];
    if (alignCols) {
      for (const [label, col2025, colCareer] of alignCols) {
        const v2025 = row[col2025];
        const vCareer = row[colCareer];
        if ((v2025 && v2025 !== "") || (vCareer && vCareer !== "")) {
          alignments[label] = {
            "2025": v2025 ? parseFloat(v2025) || null : null,
            career: vCareer ? parseFloat(vCareer) || null : null,
          };
        }
      }
    }

    // Extract overview fields from PFF_Stats
    const overview: Record<string, string | null> = {};
    const overviewMap: [string, string][] = [
      ["Age", "Age"], ["Summary", "Summary"], ["Pros", "Pros"],
      ["Cons", "Cons"], ["Player Comp", "Player Comp"],
      ["Bottom Line", "Bottom Line"], ["Round Projection", "Round Projection"],
    ];
    for (const [key, csvCol] of overviewMap) {
      const val = row[csvCol];
      if (val !== undefined && val !== null && val !== "") {
        overview[key] = val;
      }
    }

    playerRows.push({ playerId, position: pos, pffScores, alignments, overview });
  }

  // Phase 2: Compute percentile ranks within position groups (shared with the PFF API sync)
  const byPosition = new Map<string, Map<string, Record<string, string>>>();
  for (const pr of playerRows) {
    const group = byPosition.get(pr.position) ?? new Map<string, Record<string, string>>();
    group.set(pr.playerId, pr.pffScores);
    byPosition.set(pr.position, group);
  }
  const playerPffFinal = new Map<string, Record<string, ScoreWithPercentile>>();
  for (const group of byPosition.values()) {
    for (const [pid, scores] of rankWithinGroup(group)) playerPffFinal.set(pid, scores);
  }

  // Phase 3: Write to database (merge with existing data)
  // Bulk-fetch all player JSON in one query instead of N individual selects
  const pffPlayerIds = playerRows.map(pr => pr.playerId);
  const { data: pffExistingRaw } = await supabase
    .from("players")
    .select("id, pff_scores, alignments, overview")
    .in("id", pffPlayerIds);
  const pffExistingMap = new Map((pffExistingRaw ?? []).map(p => [p.id, p]));

  for (const pr of playerRows) {
    const pffScores = playerPffFinal.get(pr.playerId) || {};
    const existing = pffExistingMap.get(pr.playerId);

    const mergedPff = { ...(existing?.pff_scores || {}), ...pffScores };
    const mergedAlign = { ...(existing?.alignments || {}), ...pr.alignments };

    // Merge overview keys without auto-seeding (profile must be created explicitly)
    const mergedOverview = { ...(existing?.overview || {}), ...pr.overview };

    const { error } = await supabase
      .from("players")
      .update({
        pff_scores: mergedPff,
        alignments: mergedAlign,
        overview: mergedOverview,
      })
      .eq("id", pr.playerId);

    // Write bio fields through priority-based resolver
    const bioValues: Partial<Record<BioField, string | number | null>> = {};
    if (pr.overview["Age"]) bioValues.age = pr.overview["Age"];
    await writeBioSources(supabase, pr.playerId, "pff", bioValues);

    if (error) {
      result.errors.push(`${pr.playerId}: ${error.message}`);
    } else {
      result.updated++;
    }
  }

  return result;
}

// ─── Import: DraftBuzz Grades ───────────────────────────────────────────────

async function importDraftBuzzGrades(
  supabase: Awaited<ReturnType<typeof createSupabaseServer>>,
  caches: ImportCaches,
  rows: Record<string, string>[],
  mapping: ColumnMapping,
  sourceName: string,
): Promise<UploadResult> {
  const result: UploadResult = { success: true, inserted: 0, updated: 0, skipped: 0, errors: [] };

  // sourceName is used as the DraftBuzz sheet type indicator (e.g. "DB CB", "DB DL", etc.)
  // Determine which position group this sheet is for
  const sheetSuffix = sourceName.replace(/^DB\s*/i, "").trim().toUpperCase();
  const positionGroup = sheetSuffix;
  const gradeConfig = DRAFTBUZZ_GRADE_COLUMNS[positionGroup] || DRAFTBUZZ_GRADE_COLUMNS[sheetSuffix];

  if (!gradeConfig) {
    return {
      success: false, inserted: 0, updated: 0, skipped: 0,
      errors: [`Unknown DraftBuzz position group: "${sourceName}". Use format "DB CB", "DB DL", etc.`],
    };
  }

  // Build a case-insensitive, separator-insensitive lookup for row keys.
  // DraftBuzz CSVs from the website use "College Games" while the Excel
  // workbook uses "college_games". This normalizer lets either form work.
  const normalizeKey = (k: string) => k.toLowerCase().replace(/[\s_]+/g, "");
  function flexGet(row: Record<string, string>, ...candidates: string[]): string | undefined {
    // Try exact match first (fast path)
    for (const c of candidates) {
      if (row[c] !== undefined) return row[c];
    }
    // Fall back to normalized match against all row keys
    const normCandidates = candidates.map(normalizeKey);
    for (const key of Object.keys(row)) {
      const nk = normalizeKey(key);
      if (normCandidates.includes(nk)) return row[key];
    }
    return undefined;
  }

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    const playerName = row[mapping["player_name"]];

    if (!playerName?.trim()) { result.skipped++; continue; }

    const playerId = await resolvePlayerId(supabase, caches, playerName, {
      position: flexGet(row, "position", "Position"),
      college: flexGet(row, "college", "College", "School"),
      source: "DraftBuzz",
    });
    if (!playerId) {
      result.errors.push(`Row ${i + 1}: Could not resolve player "${playerName}"`);
      result.skipped++;
      continue;
    }

    // Build draftbuzz_grades object
    const grades: Record<string, number | null> = {};
    for (const [csvHeader, displayLabel] of gradeConfig) {
      const val = flexGet(row, csvHeader);
      if (val !== undefined && val !== null && val !== "" && val !== "#N/A") {
        const num = parseFloat(val);
        grades[displayLabel] = isNaN(num) ? null : num;
      }
    }

    // Build overview fields from DraftBuzz
    // Each entry: [overviewKey, ...candidateCsvHeaders]
    const overview: Record<string, string | null> = {};
    const overviewFields: [string, ...string[]][] = [
      ["Age", "age", "Age"],
      ["DOB", "DOB", "Date of Birth"],
      ["Draft Buzz", "overall_rating", "Overall Rating"],
      ["Games", "college_games", "College Games"],
      ["Snaps", "college_snaps", "College Snaps"],
      ["ESPN", "espn_rating", "ESPN Rating"],
      ["24/7 Sports", "rating_247", "247 Rating"],
      ["Rivals", "rivals_rating", "Rivals Rating"],
      ["Projected Role", "projected_role", "Projected Role", "Projected_role"],
    ];
    for (const [ovKey, ...candidates] of overviewFields) {
      const val = flexGet(row, ...candidates);
      if (val !== undefined && val !== null && val !== "" && val !== "#N/A") {
        overview[ovKey] = val;
      }
    }

    // Format DraftBuzz rating: extract just the integer (e.g. "88.6 / 100" → "88")
    const rawRating = flexGet(row, "overall_rating", "Overall Rating");
    if (rawRating && rawRating !== "#N/A") {
      const numPart = parseFloat(rawRating);
      overview["Draft Buzz"] = !isNaN(numPart) ? String(Math.round(numPart)) : rawRating;
    }

    // Build site_ratings from the rating fields
    const siteRatings: Record<string, string> = {};
    const ratingKeys: [string, string][] = [
      ["Draft Buzz", "Draft Buzz"],
      ["ESPN", "ESPN"],
      ["24/7 Sports", "24/7 Sports"],
      ["Rivals", "Rivals"],
    ];
    for (const [ovKey, srKey] of ratingKeys) {
      if (overview[ovKey] && overview[ovKey] !== "#N/A") {
        siteRatings[srKey] = overview[ovKey]!;
      }
    }

    // Fetch existing to merge
    const { data: existing } = await supabase
      .from("players")
      .select("draftbuzz_grades, overview, site_ratings")
      .eq("id", playerId)
      .single();

    const mergedGrades = { ...(existing?.draftbuzz_grades || {}), ...grades };

    // Merge overview keys without auto-seeding (profile must be created explicitly)
    const mergedOverview = { ...(existing?.overview || {}), ...overview };

    // Merge site_ratings
    const mergedSiteRatings = { ...(existing?.site_ratings || {}), ...siteRatings };

    const { error } = await supabase
      .from("players")
      .update({
        draftbuzz_grades: mergedGrades,
        overview: mergedOverview,
        site_ratings: mergedSiteRatings,
      })
      .eq("id", playerId);

    // Write bio fields through priority-based resolver
    const bioValues: Partial<Record<BioField, string | number | null>> = {};
    const ageVal = flexGet(row, "age", "Age");
    const dobVal = flexGet(row, "DOB", "Date of Birth");
    const gamesVal = flexGet(row, "college_games", "College Games");
    const snapsVal = flexGet(row, "college_snaps", "College Snaps");
    if (ageVal && ageVal !== "#N/A") bioValues.age = ageVal;
    if (dobVal && dobVal !== "#N/A") bioValues.dob = dobVal;
    if (gamesVal && gamesVal !== "#N/A") bioValues.games = gamesVal;
    if (snapsVal && snapsVal !== "#N/A") bioValues.snaps = snapsVal;
    await writeBioSources(supabase, playerId, "draftbuzz", bioValues);

    // ── Player Comp (Player Comparison) ──────────────────────────────
    const comp = flexGet(row, "Player Comparison", "player_comparison", "Player_Comparison");
    if (comp && comp.trim() && comp.trim() !== "N/A" && comp.trim() !== "TBD" && comp.trim() !== "0") {
      const normalizedComp = normalizeCompName(comp.trim());
      await supabase
        .from("player_comps")
        .upsert({ player_id: playerId, source: "DraftBuzz", comp: normalizedComp }, { onConflict: "player_id,source" });
    }

    // ── Projected Round (Draft Projection) ───────────────────────────────
    const projRound = flexGet(row, "Draft Projection", "draft_projection", "Draft_Projection");
    if (projRound && projRound.trim() && projRound.trim() !== "N/A" && projRound.trim() !== "TBD") {
      await supabase
        .from("projected_rounds")
        .upsert({ player_id: playerId, source: "DraftBuzz", round: projRound.trim() }, { onConflict: "player_id,source" });
    }

    if (error) {
      result.errors.push(`Row ${i + 1}: ${error.message}`);
    } else {
      result.updated++;
    }
  }

  return result;
}

// ─── Import: Athletic Scores (RAS Data) ─────────────────────────────────────

async function importAthleticScores(
  supabase: Awaited<ReturnType<typeof createSupabaseServer>>,
  caches: ImportCaches,
  rows: Record<string, string>[],
  mapping: ColumnMapping,
): Promise<UploadResult> {
  const result: UploadResult = { success: true, inserted: 0, updated: 0, skipped: 0, errors: [] };

  // RAS Data column mapping: [resultCol, gradeCol, displayLabel]
  // Each becomes { result: value, grade: gradeValue }
  // Supports both "Yd"/"Score" (RAS scraper) and "Yard"/"Grade" (legacy) column names
  const athleticFields: [string, string, string][] = [
    // [resultCol, gradeCol, displayLabel]
    ["RAS", "", "RAS"],
    ["Composite Size Grade", "", "Size"],
    ["Height", "Height Score", "Height"],
    ["Weight", "Weight Score", "Weight"],
    ["Bench", "Bench Score", "Bench"],
    ["Composite Speed Grade", "", "Speed"],
    ["Composite Explosion Grade", "", "Explosive"],
    ["Composite Agility Grade", "", "Agility"],
    ["40 Yd Dash", "40 Yd Dash Score", "40 Time"],
    ["20 Yd Split", "20 Yd Split Score", "20 Split"],
    ["10 Yd Split", "10 Yd Split Score", "10 Split"],
    ["Vertical", "Vertical Score", "Vertical"],
    ["Broad", "Broad Score", "Broad"],
    ["Shuttle", "Shuttle Score", "Shuttle"],
    ["3-Cone", "3-Cone Score", "3 Cone"],
    ["Hand Size", "", "Hand Size"],
    ["Arm Length", "", "Arm Length"],
  ];

  // Also check legacy column names (e.g. "40 Yard Dash" / "40 Yard Dash Grade")
  const legacyAliases: Record<string, string> = {
    "40 Yd Dash": "40 Yard Dash",
    "40 Yd Dash Score": "40 Yard Dash Grade",
    "20 Yd Split": "20 Yard Split",
    "20 Yd Split Score": "20 Yard Split Grade",
    "10 Yd Split": "10 Yard Split",
    "10 Yd Split Score": "10 Yard Split Grade",
    "Vertical Score": "Vertical Grade",
    "Broad Score": "Broad Grade",
    "Shuttle Score": "Shuttle Grade",
    "3-Cone Score": "3-Cone Grade",
  };

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    const playerName = row[mapping["player_name"]];

    if (!playerName?.trim()) { result.skipped++; continue; }

    const playerId = await resolvePlayerId(supabase, caches, playerName, {
      position: row[mapping["position"]] || undefined,
    });
    if (!playerId) {
      result.errors.push(`Row ${i + 1}: Could not resolve player "${playerName}"`);
      result.skipped++;
      continue;
    }

    // Build athletic_scores object
    const scores: Record<string, { result: string | null; grade: string | null }> = {};
    for (const [resultCol, gradeCol, label] of athleticFields) {
      // Try primary column name first, then legacy alias
      const resultVal = row[resultCol] || (legacyAliases[resultCol] ? row[legacyAliases[resultCol]] : undefined);
      const gradeVal = gradeCol
        ? (row[gradeCol] || (legacyAliases[gradeCol] ? row[legacyAliases[gradeCol]] : undefined))
        : undefined;

      // Only include if at least one value exists
      if ((resultVal && resultVal !== "") || (gradeVal && gradeVal !== "")) {
        scores[label] = {
          result: resultVal && resultVal !== "" ? resultVal : null,
          grade: gradeVal && gradeVal !== "" ? gradeVal : null,
        };
      }
    }

    if (Object.keys(scores).length === 0) { result.skipped++; continue; }

    // Fetch existing to merge
    const { data: existing } = await supabase
      .from("players")
      .select("athletic_scores")
      .eq("id", playerId)
      .single();

    const merged = { ...(existing?.athletic_scores || {}), ...scores };

    const { error } = await supabase
      .from("players")
      .update({ athletic_scores: merged })
      .eq("id", playerId);

    if (error) {
      result.errors.push(`Row ${i + 1}: ${error.message}`);
    } else {
      result.updated++;
    }
  }

  return result;
}

// ─── Import: Site Ratings (Grades sheet) ────────────────────────────────────

async function importSiteRatings(
  supabase: Awaited<ReturnType<typeof createSupabaseServer>>,
  caches: ImportCaches,
  rows: Record<string, string>[],
  mapping: ColumnMapping,
): Promise<UploadResult> {
  const result: UploadResult = { success: true, inserted: 0, updated: 0, skipped: 0, errors: [] };

  // Grades sheet columns: Player, School, Position, NFL, ESPN, Gridiron, Bleacher
  const ratingCols: [string, string][] = [
    ["NFL", "NFL.com"],
    ["ESPN", "ESPN"],
    ["Gridiron", "Gridiron"],
    ["Bleacher", "Bleacher Report"],
  ];

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    const playerName = row[mapping["player_name"]];

    if (!playerName?.trim()) { result.skipped++; continue; }

    const playerId = await resolvePlayerId(supabase, caches, playerName, {
      position: row[mapping["position"]] || undefined,
      college: row[mapping["college"]] || undefined,
    });
    if (!playerId) {
      result.errors.push(`Row ${i + 1}: Could not resolve player "${playerName}"`);
      result.skipped++;
      continue;
    }

    // Build site_ratings object
    const ratings: Record<string, string | null> = {};
    for (const [csvCol, displayLabel] of ratingCols) {
      const val = row[csvCol];
      if (val !== undefined && val !== null && val !== "") {
        ratings[displayLabel] = val;
      }
    }

    if (Object.keys(ratings).length === 0) { result.skipped++; continue; }

    // Fetch existing to merge
    const { data: existing } = await supabase
      .from("players")
      .select("site_ratings, overview")
      .eq("id", playerId)
      .single();

    const merged = { ...(existing?.site_ratings || {}), ...ratings };

    // Merge overview keys without auto-seeding (profile must be created explicitly)
    const mergedOverview = { ...(existing?.overview || {}) };

    // Also merge site ratings into overview (NFL.com, ESPN, etc.)
    for (const [, displayLabel] of ratingCols) {
      if (ratings[displayLabel]) {
        mergedOverview[displayLabel] = ratings[displayLabel];
      }
    }

    const { error } = await supabase
      .from("players")
      .update({ site_ratings: merged, overview: mergedOverview })
      .eq("id", playerId);

    if (error) {
      result.errors.push(`Row ${i + 1}: ${error.message}`);
    } else {
      result.updated++;
    }
  }

  return result;
}

// ─── Import: NFL Profiles ───────────────────────────────────────────────────

async function importNFLProfiles(
  supabase: Awaited<ReturnType<typeof createSupabaseServer>>,
  caches: ImportCaches,
  rows: Record<string, string>[],
  mapping: ColumnMapping,
): Promise<UploadResult> {
  const result: UploadResult = { success: true, inserted: 0, updated: 0, skipped: 0, errors: [] };
  const SOURCE = "NFL.com";

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    const playerName = row[mapping["player_name"]];
    const rawPos = row[mapping["position"]] || "";
    const school = row[mapping["school"]] || "";

    if (!playerName?.trim()) { result.skipped++; continue; }

    const playerId = await resolvePlayerId(supabase, caches, playerName, {
      position: rawPos,
      college: school,
    });
    if (!playerId) {
      result.errors.push(`Row ${i + 1}: Could not resolve player "${playerName}"`);
      result.skipped++;
      continue;
    }

    // ── 1. Player Rankings (Rank + Pos Rank) ────────────────────────────
    const rank = row[mapping["rank"]] || row["Rank"];
    const posRank = row[mapping["pos_rank"]] || row["Pos Rank"];
    if (rank) {
      const overallRank = parseInt(String(rank), 10);
      const positionalRank = posRank ? parseInt(String(posRank), 10) : null;
      if (!isNaN(overallRank)) {
        await supabase
          .from("player_rankings")
          .upsert(
            {
              player_id: playerId,
              source: SOURCE,
              overall_rank: overallRank,
              positional_rank: !isNaN(positionalRank ?? NaN) ? positionalRank : null,
            },
            { onConflict: "player_id,source" },
          );
      }
    }

    // ── 2. Site Ratings (Prospect Grade) ────────────────────────────────
    const prospectGrade = row[mapping["prospect_grade"]] || row["Prospect Grade"];
    if (prospectGrade && String(prospectGrade).trim()) {
      const { data: existing } = await supabase
        .from("players")
        .select("site_ratings, overview")
        .eq("id", playerId)
        .single();

      const merged = { ...(existing?.site_ratings || {}), [SOURCE]: String(prospectGrade) };
      const mergedOverview = { ...(existing?.overview || {}), [SOURCE]: String(prospectGrade) };

      await supabase
        .from("players")
        .update({ site_ratings: merged, overview: mergedOverview })
        .eq("id", playerId);
    }

    // ── 3. Player Comps (NFL Comparison) ────────────────────────────────
    // Remove legacy "NFL" comp (old spreadsheet key) — "NFL.com" is the canonical upload source
    await supabase.from("player_comps").delete().eq("player_id", playerId).eq("source", "NFL");

    const comp = row[mapping["nfl_comparison"]] || row["NFL Comparison"];
    if (comp && comp.trim() && comp.trim() !== "N/A") {
      const normalizedComp = normalizeCompName(comp.trim());
      await supabase
        .from("player_comps")
        .upsert({ player_id: playerId, source: SOURCE, comp: normalizedComp }, { onConflict: "player_id,source" });
    }

    // ── 4. Commentary (Overview, Strengths, Weaknesses, Sources Tell Us) ─
    const overview = row[mapping["overview"]] || row["Overview"];
    const strengths = row[mapping["strengths"]] || row["Strengths"];
    const weaknesses = row[mapping["weaknesses"]] || row["Weaknesses"];
    const sourcesTellUs = row[mapping["sources_tell_us"]] || row["Sources Tell Us"];

    const sections: { title: string; text: string }[] = [];
    if (overview?.trim()) sections.push({ title: "Overview", text: overview.trim() });
    if (strengths?.trim()) sections.push({ title: "Strengths", text: strengths.trim() });
    if (weaknesses?.trim()) sections.push({ title: "Weaknesses", text: weaknesses.trim() });
    if (sourcesTellUs?.trim() && sourcesTellUs.trim() !== "N/A") {
      sections.push({ title: "Sources Tell Us", text: sourcesTellUs.trim() });
    }

    if (sections.length > 0) {
      // Delete existing commentary for this source and legacy source name, then insert fresh
      await supabase.from("commentary").delete().eq("player_id", playerId).eq("source", SOURCE);
      await supabase.from("commentary").delete().eq("player_id", playerId).eq("source", "Lance Zierlein (NFL.com)");
      await supabase.from("commentary").insert({
        player_id: playerId,
        source: SOURCE,
        sections,
      });
    }

    // ── 5. Player columns (eligibility only) ─
    // NOTE: strengths, weaknesses, player_summary, projected_role are manually authored — never overwrite from imports
    const updateData: Record<string, unknown> = {};

    // Eligibility → year via bio_sources
    const eligibility = row[mapping["eligibility"]] || row["Eligibility"];
    if (eligibility?.trim()) {
      await writeBioSources(supabase, playerId, "nfl_com", { year: eligibility.trim() });
    }

    if (Object.keys(updateData).length > 0) {
      await supabase.from("players").update(updateData).eq("id", playerId);
    }

    // ── 6. NFL Score Breakdown (Production / Athleticism / Total) + Grade ────
    const prospectGradeIndicator = row[mapping["prospect_grade_indicator"]] || row["Prospect_Grade_Indicator"] || row["Prospect Grade Indicator"];
    const productionScore = row[mapping["production_score"]] || row["Production_Score"];
    const productionScoreRank = row[mapping["production_score_rank"]] || row["Production_Score_Rank"];
    const athleticismScore = row[mapping["athleticism_score"]] || row["Athleticism_Score"];
    const athleticismScoreRank = row[mapping["athleticism_score_rank"]] || row["Athleticism_Score_Rank"];
    const totalScore = row[mapping["total_score"]] || row["Total_Score"];
    const totalScoreRank = row[mapping["total_score_rank"]] || row["Total_Score_Rank"];

    const hasScores = [productionScore, athleticismScore, totalScore, prospectGrade, prospectGradeIndicator].some(v => v?.trim());
    if (hasScores) {
      const { data: existingPlayer } = await supabase
        .from("players")
        .select("nfl_profile")
        .eq("id", playerId)
        .single();

      const existingNflProfile = (existingPlayer?.nfl_profile as Record<string, unknown>) || {};
      const updatedNflProfile = {
        ...existingNflProfile,
        ...(prospectGrade?.trim() ? { prospect_grade: prospectGrade.trim() } : {}),
        ...(prospectGradeIndicator?.trim() ? { prospect_grade_indicator: prospectGradeIndicator.trim() } : {}),
        ...(productionScore?.trim() ? { production_score: productionScore.trim() } : {}),
        ...(productionScoreRank?.trim() ? { production_score_rank: productionScoreRank.trim() } : {}),
        ...(athleticismScore?.trim() ? { athleticism_score: athleticismScore.trim() } : {}),
        ...(athleticismScoreRank?.trim() ? { athleticism_score_rank: athleticismScoreRank.trim() } : {}),
        ...(totalScore?.trim() ? { total_score: totalScore.trim() } : {}),
        ...(totalScoreRank?.trim() ? { total_score_rank: totalScoreRank.trim() } : {}),
      };

      await supabase
        .from("players")
        .update({ nfl_profile: updatedNflProfile })
        .eq("id", playerId);
    }

    result.updated++;
  }

  return result;
}

// ─── Import: Bleacher Report Profiles ───────────────────────────────────────

async function importBleacherProfiles(
  supabase: Awaited<ReturnType<typeof createSupabaseServer>>,
  caches: ImportCaches,
  rows: Record<string, string>[],
  mapping: ColumnMapping,
): Promise<UploadResult> {
  const result: UploadResult = { success: true, inserted: 0, updated: 0, skipped: 0, errors: [] };
  const SOURCE = "Bleacher Report";

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    const playerName = row[mapping["player_name"]];

    if (!playerName?.trim()) { result.skipped++; continue; }

    const playerId = await resolvePlayerId(supabase, caches, playerName, {});
    if (!playerId) {
      result.errors.push(`Row ${i + 1}: Could not resolve player "${playerName}"`);
      result.skipped++;
      continue;
    }

    // ── 1. Player Rankings (Overall Rank) ───────────────────────────────
    const rank = row[mapping["overall_rank"]];
    if (rank) {
      const overallRank = parseInt(String(rank), 10);
      if (!isNaN(overallRank)) {
        // Write to player_rankings (profile pages)
        await supabase
          .from("player_rankings")
          .upsert(
            { player_id: playerId, source: SOURCE, overall_rank: overallRank, positional_rank: null },
            { onConflict: "player_id,source" },
          );
        // Also write to rankings (Rankings Tab)
        const slug = playerSlug(caches, playerId, playerName);
        await supabase
          .from("rankings")
          .upsert({ player_id: playerId, source: SOURCE, rank_value: overallRank, slug }, { onConflict: "player_id,source" });
      }
    }

    // ── 2. Site Ratings + Overview (Grade) ──────────────────────────────
    const grade = row[mapping["grade"]];
    if (grade && String(grade).trim()) {
      const { data: existing } = await supabase
        .from("players")
        .select("site_ratings, overview")
        .eq("id", playerId)
        .single();

      const merged = { ...(existing?.site_ratings || {}), [SOURCE]: String(grade) };
      const mergedOverview = { ...(existing?.overview || {}), [SOURCE]: String(grade) };

      await supabase
        .from("players")
        .update({ site_ratings: merged, overview: mergedOverview })
        .eq("id", playerId);
    }

    // ── 3. Player Comps (Pro Comparison) ────────────────────────────────
    const comp = row[mapping["pro_comparison"]];
    if (comp && comp.trim() && comp.trim() !== "N/A") {
      const normalizedComp = normalizeCompName(comp.trim());
      await supabase
        .from("player_comps")
        .upsert({ player_id: playerId, source: SOURCE, comp: normalizedComp }, { onConflict: "player_id,source" });
    }

    // ── 4. Projected Round ──────────────────────────────────────────────
    const projRound = row[mapping["projected_round"]];
    if (projRound && projRound.trim()) {
      await supabase
        .from("projected_rounds")
        .upsert({ player_id: playerId, source: SOURCE, round: projRound.trim() }, { onConflict: "player_id,source" });
    }

    // ── 5. Commentary (Overall, Positives, Negatives) ───────────────────
    const overall = row[mapping["overall"]];
    const positives = row[mapping["positives"]];
    const negatives = row[mapping["negatives"]];

    const sections: { title: string; text: string }[] = [];
    if (overall?.trim()) sections.push({ title: "Overview", text: overall.trim() });
    if (positives?.trim()) sections.push({ title: "Positives", text: positives.trim() });
    if (negatives?.trim()) sections.push({ title: "Negatives", text: negatives.trim() });

    if (sections.length > 0) {
      await supabase.from("commentary").delete().eq("player_id", playerId).eq("source", SOURCE);
      await supabase.from("commentary").insert({
        player_id: playerId,
        source: SOURCE,
        sections,
      });
    }

    // NOTE: strengths, weaknesses, player_summary, projected_role are manually authored — never overwrite from imports

    result.updated++;
  }

  return result;
}

// ─── Import: TDN Profiles ───────────────────────────────────────────────────

async function importTDNProfiles(
  supabase: Awaited<ReturnType<typeof createSupabaseServer>>,
  caches: ImportCaches,
  rows: Record<string, string>[],
  mapping: ColumnMapping,
): Promise<UploadResult> {
  const result: UploadResult = { success: true, inserted: 0, updated: 0, skipped: 0, errors: [] };
  const SOURCE = "The Draft Network";

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    const playerName = row[mapping["player_name"]];
    const rawPos = row[mapping["position"]] || "";
    const school = row[mapping["school"]] || "";

    if (!playerName?.trim()) { result.skipped++; continue; }

    const playerId = await resolvePlayerId(supabase, caches, playerName, {
      position: rawPos,
      college: school,
    });
    if (!playerId) {
      result.errors.push(`Row ${i + 1}: Could not resolve player "${playerName}"`);
      result.skipped++;
      continue;
    }

    // ── 1. Player Rankings (Rank + Pos Rank) ────────────────────────────
    const rank = row[mapping["rank"]];
    const posRank = row[mapping["pos_rank"]];
    if (rank) {
      const overallRank = parseInt(String(rank), 10);
      const positionalRank = posRank ? parseInt(String(posRank), 10) : null;
      if (!isNaN(overallRank)) {
        await supabase
          .from("player_rankings")
          .upsert(
            {
              player_id: playerId,
              source: SOURCE,
              overall_rank: overallRank,
              positional_rank: !isNaN(positionalRank ?? NaN) ? positionalRank : null,
            },
            { onConflict: "player_id,source" },
          );
      }
    }

    // ── 2. Projected Round ──────────────────────────────────────────────
    const projRound = row[mapping["projected_round"]];
    if (projRound && projRound.trim()) {
      await supabase
        .from("projected_rounds")
        .upsert({ player_id: playerId, source: SOURCE, round: projRound.trim() }, { onConflict: "player_id,source" });
    }

    // ── 3. Commentary (Summary, Strengths, Concerns) ────────────────────
    const summary = row[mapping["summary"]];
    const strengths = row[mapping["strengths"]];
    const concerns = row[mapping["concerns"]];

    const sections: { title: string; text: string }[] = [];
    if (summary?.trim()) sections.push({ title: "Summary", text: summary.trim() });
    if (strengths?.trim()) sections.push({ title: "Strengths", text: strengths.trim() });
    if (concerns?.trim()) sections.push({ title: "Concerns", text: concerns.trim() });

    if (sections.length > 0) {
      await supabase.from("commentary").delete().eq("player_id", playerId).eq("source", SOURCE);
      await supabase.from("commentary").insert({
        player_id: playerId,
        source: SOURCE,
        sections,
      });
    }

    // NOTE: strengths, weaknesses, player_summary, projected_role are manually authored — never overwrite from imports

    result.updated++;
  }

  return result;
}

// ─── Import: ESPN Profiles ──────────────────────────────────────────────────

async function importESPNProfiles(
  supabase: Awaited<ReturnType<typeof createSupabaseServer>>,
  caches: ImportCaches,
  rows: Record<string, string>[],
  mapping: ColumnMapping,
): Promise<UploadResult> {
  const result: UploadResult = { success: true, inserted: 0, updated: 0, skipped: 0, errors: [] };
  const SOURCE = "ESPN";

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    const playerName = row[mapping["player_name"]];
    const rawPos = row[mapping["position"]] || "";
    const school = row[mapping["school"]] || "";

    if (!playerName?.trim()) { result.skipped++; continue; }

    const playerId = await resolvePlayerId(supabase, caches, playerName, {
      position: rawPos,
      college: school,
    });
    if (!playerId) {
      result.errors.push(`Row ${i + 1}: Could not resolve player "${playerName}"`);
      result.skipped++;
      continue;
    }

    // ── 1. Rankings (Rankings page + profile page) ──────────────────────
    const rank = row[mapping["rank"]];
    const posRank = row[mapping["pos_rank"]];
    const slug = playerSlug(caches, playerId, playerName);
    if (rank) {
      const overallRank = parseInt(String(rank), 10);
      const positionalRank = posRank ? parseInt(String(posRank), 10) : null;
      if (!isNaN(overallRank)) {
        // rankings table — drives the Rankings page
        await supabase
          .from("rankings")
          .upsert({ player_id: playerId, source: SOURCE, rank_value: overallRank, slug }, { onConflict: "player_id,source" });

        // positional_rankings table
        if (!isNaN(positionalRank ?? NaN) && positionalRank !== null) {
          await supabase
            .from("positional_rankings")
            .upsert({ player_id: playerId, source: SOURCE, rank_value: positionalRank, slug }, { onConflict: "player_id,source" });
        }

        // player_rankings table — drives profile pages
        await supabase
          .from("player_rankings")
          .upsert(
            {
              player_id: playerId,
              source: SOURCE,
              overall_rank: overallRank,
              positional_rank: !isNaN(positionalRank ?? NaN) ? positionalRank : null,
            },
            { onConflict: "player_id,source" },
          );
      }
    }

    // ── 2. Site Ratings + Overview (Grade) ──────────────────────────────
    const grade = row[mapping["grade"]];
    if (grade && String(grade).trim()) {
      const { data: existing } = await supabase
        .from("players")
        .select("site_ratings, overview")
        .eq("id", playerId)
        .single();

      const merged = { ...(existing?.site_ratings || {}), [SOURCE]: String(grade) };
      const mergedOverview = { ...(existing?.overview || {}), [SOURCE]: String(grade) };

      await supabase
        .from("players")
        .update({ site_ratings: merged, overview: mergedOverview })
        .eq("id", playerId);
    }

    // ── 3. Commentary (Analysis) ────────────────────────────────────────
    const analysis = row[mapping["analysis"]];
    if (analysis?.trim() && analysis.trim() !== "N/A") {
      const sections: { title: string; text: string }[] = [
        { title: "Analysis", text: analysis.trim() },
      ];

      await supabase.from("commentary").delete().eq("player_id", playerId).eq("source", SOURCE);
      await supabase.from("commentary").insert({
        player_id: playerId,
        source: SOURCE,
        sections,
      });
    }

    // NOTE: strengths, weaknesses, player_summary, projected_role are manually authored — never overwrite from imports

    result.updated++;
  }

  return result;
}

// ─── Import: Walter Football Scouting Reports ──────────────────────────────

async function importWalterReports(
  supabase: Awaited<ReturnType<typeof createSupabaseServer>>,
  caches: ImportCaches,
  rows: Record<string, string>[],
  mapping: ColumnMapping,
): Promise<UploadResult> {
  const result: UploadResult = { success: true, inserted: 0, updated: 0, skipped: 0, errors: [] };
  const SOURCE = "Walter Football";

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    const playerName = row[mapping["player_name"]];

    if (!playerName?.trim()) { result.skipped++; continue; }

    const playerId = await resolvePlayerId(supabase, caches, playerName, {
      position: mapping["position"] ? row[mapping["position"]] : undefined,
      college: mapping["school"] ? row[mapping["school"]] : undefined,
    });

    if (!playerId) {
      result.errors.push(`Row ${i + 1}: Could not resolve player "${playerName}"`);
      result.skipped++;
      continue;
    }

    // ── 1. walter_profile on players table (player_comp) ────────────────
    const playerComp = row[mapping["player_comp"]];
    if (playerComp?.trim()) {
      await supabase
        .from("players")
        .update({ walter_profile: { player_comp: playerComp.trim() } })
        .eq("id", playerId);

      // Also upsert into player_comps table
      const normalizedComp = normalizeCompName(playerComp.trim());
      await supabase
        .from("player_comps")
        .upsert({ player_id: playerId, source: SOURCE, comp: normalizedComp }, { onConflict: "player_id,source" });
    }

    // ── 2. Commentary (Overview, Strengths, Weaknesses, Player Comp) ────
    const summary = row[mapping["summary"]];
    const strengths = row[mapping["strengths"]];
    const weaknesses = row[mapping["weaknesses"]];

    const sections: { title: string; text: string }[] = [];
    if (summary?.trim()) sections.push({ title: "Overview", text: summary.trim() });
    if (strengths?.trim()) sections.push({ title: "Strengths", text: strengths.trim() });
    if (weaknesses?.trim()) sections.push({ title: "Weaknesses", text: weaknesses.trim() });
    if (playerComp?.trim()) sections.push({ title: "Player Comp", text: playerComp.trim() });

    if (sections.length > 0) {
      await supabase.from("commentary").delete().eq("player_id", playerId).eq("source", SOURCE);
      await supabase.from("commentary").insert({
        player_id: playerId,
        source: SOURCE,
        sections,
      });
    }

    result.updated++;
  }

  return result;
}

// ─── Main Import Dispatcher ────────────────────────────────────────────────

// ─── Import: Bio Data ───────────────────────────────────────────────────────

async function importBioData(
  supabase: Awaited<ReturnType<typeof createSupabaseServer>>,
  caches: ImportCaches,
  rows: Record<string, string>[],
  mapping: ColumnMapping,
  sourceName: string,
  bioPriority?: number,
): Promise<UploadResult> {
  const result: UploadResult = { success: true, inserted: 0, updated: 0, skipped: 0, errors: [] };

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    const playerName = row[mapping["player_name"]];

    if (!playerName?.trim()) { result.skipped++; continue; }

    // A caller that already matched the player (the Walter Football rankings
    // import) passes its id, so same-name players can't be mixed up.
    const givenId = mapping["player_id"] ? row[mapping["player_id"]]?.trim() : undefined;
    const given = givenId ? caches.playerCache.find((p) => p.id === givenId) : undefined;
    if (givenId && !given) {
      result.errors.push(`Row ${i + 1}: Player "${playerName}" is not on the ${caches.draftYear} board`);
      result.skipped++;
      continue;
    }
    const playerId = given?.id ?? await resolvePlayerId(supabase, caches, playerName, {
      position: mapping["position"] ? row[mapping["position"]] : undefined,
      college: mapping["college"] ? row[mapping["college"]] : undefined,
    });

    if (!playerId) {
      result.errors.push(`Row ${i + 1}: Could not resolve player "${playerName}"`);
      result.skipped++;
      continue;
    }

    const bioValues: Partial<Record<BioField, string | number | null>> = {};
    const heightRaw        = mapping["height"]          ? row[mapping["height"]]          : undefined;
    const weightRaw        = mapping["weight"]          ? row[mapping["weight"]]          : undefined;
    const ageRaw           = mapping["age"]             ? row[mapping["age"]]             : undefined;
    const dobRaw           = mapping["dob"]             ? row[mapping["dob"]]             : undefined;
    const yearRaw          = mapping["year"]            ? row[mapping["year"]]            : undefined;
    const gamesRaw         = mapping["games"]           ? row[mapping["games"]]           : undefined;
    const snapsRaw         = mapping["snaps"]           ? row[mapping["snaps"]]           : undefined;
    const posRaw           = mapping["position"]        ? row[mapping["position"]]        : undefined;
    const collegeRaw       = mapping["college"]         ? row[mapping["college"]]         : undefined;
    const projRoundRaw     = mapping["projected_round"] ? row[mapping["projected_round"]] : undefined;

    if (heightRaw?.trim())    bioValues.height          = heightRaw.trim();
    if (weightRaw?.trim())    bioValues.weight          = weightRaw.trim();
    if (ageRaw?.trim())       bioValues.age             = ageRaw.trim();
    if (dobRaw?.trim())       bioValues.dob             = dobRaw.trim();
    if (yearRaw?.trim())      bioValues.year            = yearRaw.trim();
    if (gamesRaw?.trim())     bioValues.games           = gamesRaw.trim();
    if (snapsRaw?.trim())     bioValues.snaps           = snapsRaw.trim();
    if (posRaw?.trim())       bioValues.position        = normalizePosition(posRaw.trim()) || posRaw.trim();
    if (projRoundRaw?.trim()) bioValues.projected_round = projRoundRaw.trim();
    if (collegeRaw?.trim())   bioValues.college         = normalizeCollege(
      collegeRaw.trim(),
      caches.collegeCorrections,
      caches.pendingColleges,
      sourceName,
    );

    if (Object.keys(bioValues).length === 0) {
      result.skipped++;
      continue;
    }

    const bioConflicts = await writeBioSources(supabase, playerId, sourceName, bioValues, bioPriority);
    result.errors.push(...bioConflicts);
    result.updated++;
  }

  return result;
}

// ─── Import: PFF Big Board ──────────────────────────────────────────────────

async function importPFFBigBoard(
  supabase: Awaited<ReturnType<typeof createSupabaseServer>>,
  caches: ImportCaches,
  rows: Record<string, string>[],
  mapping: ColumnMapping,
): Promise<UploadResult> {
  const result: UploadResult = { success: true, inserted: 0, updated: 0, skipped: 0, errors: [] };
  const RANKING_SOURCE = "PFF";
  const SCOUTING_SOURCE = "PFF";
  const BIO_SOURCE = "pff";
  const BIO_PRIORITY = 4;

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    const playerName = row[mapping["player_name"]];

    if (!playerName?.trim()) { result.skipped++; continue; }

    // A caller that already knows the player (the Big Board collector) passes
    // its id, so two players with the same name can't be mixed up.
    const givenId = mapping["player_id"] ? row[mapping["player_id"]]?.trim() : undefined;
    const given = givenId ? caches.playerCache.find((p) => p.id === givenId) : undefined;
    if (givenId && !given) {
      result.errors.push(`Row ${i + 1}: Player "${playerName}" is not on the ${caches.draftYear} board`);
      result.skipped++;
      continue;
    }
    const playerId = given?.id ?? await resolvePlayerId(supabase, caches, playerName, {
      position: mapping["position"] ? row[mapping["position"]] : undefined,
      college: mapping["college"] ? row[mapping["college"]] : undefined,
    });

    if (!playerId) {
      result.errors.push(`Row ${i + 1}: Could not resolve player "${playerName}"`);
      result.skipped++;
      continue;
    }

    const slug = given?.slug ?? toSlug(playerName);

    // ── 1. Overall ranking ──────────────────────────────────────────────────
    const rankRaw = mapping["rank"] ? row[mapping["rank"]] : undefined;
    if (rankRaw?.trim()) {
      const rankValue = parseFloat(rankRaw);
      if (!isNaN(rankValue)) {
        await supabase
          .from("rankings")
          .upsert({ player_id: playerId, source: RANKING_SOURCE, rank_value: rankValue, slug }, { onConflict: "player_id,source" });

        // Sync to player_rankings so profile pages show it
        await supabase
          .from("player_rankings")
          .upsert(
            { player_id: playerId, source: RANKING_SOURCE, overall_rank: rankValue, positional_rank: null },
            { onConflict: "player_id,source" },
          );
      }
    }

    // ── 2. Bio data (height, weight, age, year/class) ───────────────────────
    const bioValues: Partial<Record<BioField, string | number | null>> = {};
    const heightRaw = mapping["height"] ? row[mapping["height"]] : undefined;
    const weightRaw = mapping["weight"] ? row[mapping["weight"]] : undefined;
    const ageRaw    = mapping["age"]    ? row[mapping["age"]]    : undefined;
    const yearRaw   = mapping["year"]   ? row[mapping["year"]]   : undefined;

    if (heightRaw?.trim()) bioValues.height = heightRaw.trim();
    if (weightRaw?.trim()) bioValues.weight = weightRaw.trim();
    // Skip em-dash and any non-numeric age values
    if (ageRaw?.trim() && ageRaw.trim() !== "—" && !isNaN(parseFloat(ageRaw.trim()))) {
      bioValues.age = ageRaw.trim();
    }
    if (yearRaw?.trim()) bioValues.year = yearRaw.trim();

    if (Object.keys(bioValues).length > 0) {
      await writeBioSources(supabase, playerId, BIO_SOURCE, bioValues, BIO_PRIORITY);
    }

    // ── 3. Scouting commentary ──────────────────────────────────────────────
    const bottomLine  = mapping["bottom_line"]  ? row[mapping["bottom_line"]]  : undefined;
    const summary     = mapping["summary"]      ? row[mapping["summary"]]      : undefined;
    const pros        = mapping["pros"]         ? row[mapping["pros"]]         : undefined;
    const cons        = mapping["cons"]         ? row[mapping["cons"]]         : undefined;
    const playerComp  = mapping["player_comp"]  ? row[mapping["player_comp"]]  : undefined;

    const sections: { title: string; text: string }[] = [];
    if (bottomLine?.trim())  sections.push({ title: "Bottom Line", text: bottomLine.trim() });
    if (summary?.trim())     sections.push({ title: "Summary",     text: summary.trim() });
    if (pros?.trim())        sections.push({ title: "Pros",        text: pros.trim() });
    if (cons?.trim())        sections.push({ title: "Cons",        text: cons.trim() });
    if (playerComp?.trim())  sections.push({ title: "Player Comp", text: playerComp.trim() });

    if (sections.length > 0) {
      await supabase.from("commentary").delete().eq("player_id", playerId).eq("source", SCOUTING_SOURCE);
      await supabase.from("commentary").insert({ player_id: playerId, source: SCOUTING_SOURCE, sections });
    }

    // ── 4. Player comp table ────────────────────────────────────────────────
    if (playerComp?.trim()) {
      const normalizedComp = normalizeCompName(playerComp.trim());
      await supabase
        .from("player_comps")
        .upsert({ player_id: playerId, source: SCOUTING_SOURCE, comp: normalizedComp }, { onConflict: "player_id,source" });
    }

    result.updated++;
  }

  // Auto-record source date for this explicit rank upload
  if (result.inserted + result.updated > 0) {
    const now = new Date().toISOString();
    await supabase
      .from("source_dates")
      .upsert({ source: RANKING_SOURCE, source_type: "ranking", date: now, draft_year: caches.draftYear }, { onConflict: "source,source_type,draft_year" });
  }

  return result;
}

// ─── Import: PFF Preseason Commentary ─────────────────────────────────────

async function importPFFPreseason(
  supabase: Awaited<ReturnType<typeof createSupabaseServer>>,
  caches: ImportCaches,
  rows: Record<string, string>[],
  mapping: ColumnMapping,
): Promise<UploadResult> {
  const result: UploadResult = { success: true, inserted: 0, updated: 0, skipped: 0, errors: [] };
  const SCOUTING_SOURCE = "PFF Preseason";

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    const playerName = row[mapping["player_name"]];

    if (!playerName?.trim()) { result.skipped++; continue; }

    const playerId = await resolvePlayerId(supabase, caches, playerName, {
      position: mapping["position"] ? row[mapping["position"]] : undefined,
      college: mapping["college"] ? row[mapping["college"]] : undefined,
    });

    if (!playerId) {
      result.errors.push(`Row ${i + 1}: Could not resolve player "${playerName}"`);
      result.skipped++;
      continue;
    }

    const commentaryRaw = mapping["commentary"] ? row[mapping["commentary"]] : undefined;

    if (!commentaryRaw?.trim()) {
      result.skipped++;
      continue;
    }

    const sections = [{ title: null as string | null, text: commentaryRaw.trim() }];
    await supabase.from("commentary").delete().eq("player_id", playerId).eq("source", SCOUTING_SOURCE);
    await supabase.from("commentary").insert({ player_id: playerId, source: SCOUTING_SOURCE, sections });

    result.updated++;
  }

  return result;
}

// ─── Import: Matt Miller Profiles ────────────────────────────────────────────

async function importMillerProfiles(
  supabase: Awaited<ReturnType<typeof createSupabaseServer>>,
  caches: ImportCaches,
  rows: Record<string, string>[],
  mapping: ColumnMapping,
): Promise<UploadResult> {
  const result: UploadResult = { success: true, inserted: 0, updated: 0, skipped: 0, errors: [] };
  const SCOUTING_SOURCE = "Matt Miller";

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    const playerName = row[mapping["player_name"]];

    if (!playerName?.trim()) { result.skipped++; continue; }

    const playerId = await resolvePlayerId(supabase, caches, playerName, {
      position: mapping["position"] ? row[mapping["position"]] : undefined,
      college: mapping["college"] ? row[mapping["college"]] : undefined,
    });

    if (!playerId) {
      result.errors.push(`Row ${i + 1}: Could not resolve player "${playerName}"`);
      result.skipped++;
      continue;
    }

    const commentaryRaw = mapping["commentary"] ? row[mapping["commentary"]] : undefined;

    if (!commentaryRaw?.trim()) {
      result.skipped++;
      continue;
    }

    const sections = [{ title: null as string | null, text: commentaryRaw.trim() }];
    await supabase.from("commentary").delete().eq("player_id", playerId).eq("source", SCOUTING_SOURCE);
    await supabase.from("commentary").insert({ player_id: playerId, source: SCOUTING_SOURCE, sections });

    result.updated++;
  }

  return result;
}

export async function importData(
  dataType: DataType,
  rows: Record<string, string>[],
  mapping: ColumnMapping,
  sourceName: string,
  bioPriority?: number,
  draftYear: number = 2026,
): Promise<UploadResult> {
  // Normalize source name (e.g. "nfl.com" → "NFL.com")
  sourceName = normalizeSourceName(sourceName);

  // Validate source is in the canonical list for ranking data types
  if (dataType === "rankings") {
    if (!RANKING_SOURCES.includes(sourceName as (typeof RANKING_SOURCES)[number])) {
      return {
        success: false,
        inserted: 0,
        updated: 0,
        skipped: 0,
        errors: [`Invalid source "${sourceName}". Must be one of: ${RANKING_SOURCES.join(", ")}`],
      };
    }
  }

  if (dataType === "bio_data") {
    if (!BIO_SOURCES.includes(sourceName as (typeof BIO_SOURCES)[number])) {
      return {
        success: false,
        inserted: 0,
        updated: 0,
        skipped: 0,
        errors: [`Invalid source "${sourceName}". Must be one of: ${BIO_SOURCES.join(", ")}`],
      };
    }
  }

  const supabase = await createSupabaseServer();
  const { data: { user } } = await supabase.auth.getUser();
  const adminEmail = process.env.ADMIN_EMAIL;
  if (!user || !adminEmail || user.email !== adminEmail) throw new Error("Unauthorized");

  // Build fresh caches scoped to this import batch (not shared across requests)
  const caches = await buildCaches(supabase, draftYear);

  let result: UploadResult;

  // Determine source_type for auto-updating source_dates
  let autoDateType: "ranking" | "mock" | null = null;

  switch (dataType) {
    case "rankings":
      result = await importRankings(supabase, caches, rows, mapping, sourceName, bioPriority);
      autoDateType = "ranking";
      break;
    case "mocks":
      result = await importMocks(supabase, caches, rows, mapping, sourceName);
      autoDateType = "mock";
      break;
    case "source_dates":
      result = await importSourceDates(supabase, rows, mapping, draftYear);
      break;
    case "pff_scores":
      result = await importPFFScores(supabase, caches, rows, mapping);
      break;
    case "draftbuzz_grades":
      result = await importDraftBuzzGrades(supabase, caches, rows, mapping, sourceName);
      break;
    case "athletic_scores":
      result = await importAthleticScores(supabase, caches, rows, mapping);
      break;
    case "site_ratings":
      result = await importSiteRatings(supabase, caches, rows, mapping);
      break;
    case "nfl_profiles":
      result = await importNFLProfiles(supabase, caches, rows, mapping);
      break;
    case "bleacher_profiles":
      result = await importBleacherProfiles(supabase, caches, rows, mapping);
      break;
    case "espn_profiles":
      result = await importESPNProfiles(supabase, caches, rows, mapping);
      autoDateType = "ranking";
      break;
    case "bio_data":
      result = await importBioData(supabase, caches, rows, mapping, sourceName, bioPriority);
      break;
    case "pff_big_board":
      result = await importPFFBigBoard(supabase, caches, rows, mapping);
      // autoDateType omitted because we manually update the date in importPFFBigBoard using the specific valid RANKING_SOURCE.
      break;
    case "pff_preseason":
      result = await importPFFPreseason(supabase, caches, rows, mapping);
      break;
    case "miller_profiles":
      result = await importMillerProfiles(supabase, caches, rows, mapping);
      break;
    default:
      result = { success: false, inserted: 0, updated: 0, skipped: 0, errors: [`Unknown data type: ${dataType}`] };
  }

  // Flush any pending colleges queued during this import batch
  await flushPendingColleges(supabase, caches.pendingColleges);

  // Auto-update source_dates when importing rankings or mocks
  if (autoDateType && sourceName && result.inserted + result.updated > 0) {
    const now = new Date().toISOString();
    await supabase
      .from("source_dates")
      .upsert({ source: sourceName, source_type: autoDateType, date: now, draft_year: draftYear }, { onConflict: "source,source_type,draft_year" });
  }

  // Revalidate all public paths after import
  revalidatePath("/");
  revalidatePath("/rankings");
  revalidatePath("/mocks");
  revalidatePath("/boards");
  revalidatePath("/players");
  revalidatePath("/player", "layout");

  return result;
}

// ─── Delete Source Data ─────────────────────────────────────────────────────

export async function deleteSourceData(
  dataType: DataType,
  sourceName: string,
  draftYear: number = 2026,
): Promise<{ success: boolean; deleted: number; error?: string }> {
  const supabase = await createSupabaseServer();
  const { data: { user } } = await supabase.auth.getUser();
  const adminEmail = process.env.ADMIN_EMAIL;
  if (!user || !adminEmail || user.email !== adminEmail) throw new Error("Unauthorized");

  let table: string;
  switch (dataType) {
    case "rankings": table = "rankings"; break;
    case "mocks": table = "mock_picks"; break;
    case "source_dates": table = "source_dates"; break;
    // Profile importers write to players table JSON fields — no source-based deletion
    case "pff_scores":
    case "draftbuzz_grades":
    case "athletic_scores":
    case "site_ratings":
      return { success: false, deleted: 0, error: "Profile data cannot be deleted by source. Edit individual players instead." };
    // Multi-table importers write to several tables — no simple source-based deletion
    case "nfl_profiles":
    case "bleacher_profiles":
    case "pff_big_board":
    case "pff_preseason":
    case "miller_profiles":
      return { success: false, deleted: 0, error: "Multi-table profile data cannot be deleted by source. Edit individual players instead." };
    default: return { success: false, deleted: 0, error: "Unknown data type" };
  }

  let count = 0;
  if (table === "rankings") {
    // Rankings have no draft_year column: scope through the class's players, or
    // deleting a source on one class would wipe it from the other class too.
    // The profile and position-board copies (player_rankings,
    // positional_rankings) go with it, along with the source's date for the class.
    let ids: string[];
    try {
      ids = await classPlayerIds(supabase, draftYear);
    } catch (e) {
      return { success: false, deleted: 0, error: e instanceof Error ? e.message : String(e) };
    }
    for (const tbl of ["rankings", "positional_rankings", "player_rankings"]) {
      for (let i = 0; i < ids.length; i += 150) {
        const { error, count: n } = await supabase
          .from(tbl)
          .delete({ count: "exact" })
          .eq("source", sourceName)
          .in("player_id", ids.slice(i, i + 150));
        if (error) return { success: false, deleted: count, error: `${tbl}: ${error.message}` };
        if (tbl === "rankings") count += n ?? 0;
      }
    }
    const { error: dateError } = await supabase
      .from("source_dates")
      .delete()
      .eq("source", sourceName)
      .eq("source_type", "ranking")
      .eq("draft_year", draftYear);
    if (dateError) return { success: false, deleted: count, error: `source_dates: ${dateError.message}` };
  } else {
    // mock_picks and source_dates carry draft_year directly
    const { error, count: n } = await supabase
      .from(table)
      .delete({ count: "exact" })
      .eq("source", sourceName)
      .eq("draft_year", draftYear);
    if (error) return { success: false, deleted: 0, error: error.message };
    count = n ?? 0;
  }

  // If a mock source was deleted, recompute ADP from remaining mocks
  if (dataType === "mocks") {
    await recomputeADPFromMocks(supabase);
  }

  revalidatePath("/");
  revalidatePath("/rankings");
  revalidatePath("/mocks");
  revalidatePath("/boards");
  revalidatePath("/players");

  return { success: true, deleted: count };
}

/** Every player id in one draft class, paged past PostgREST's 1000-row cap. */
async function classPlayerIds(
  supabase: Awaited<ReturnType<typeof createSupabaseServer>>,
  draftYear: number,
): Promise<string[]> {
  const ids: string[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase
      .from("players").select("id").eq("draft_year", draftYear).order("id").range(from, from + 999);
    if (error) throw new Error(`Loading the ${draftYear} class failed: ${error.message}`);
    ids.push(...(data ?? []).map((r) => r.id as string));
    if (!data || data.length < 1000) break;
  }
  return ids;
}

// ─── Get Existing Sources ───────────────────────────────────────────────────

export async function getExistingSources(dataType: DataType, draftYear: number = 2026): Promise<string[]> {
  const supabase = await createSupabaseServer();

  let table: string;
  switch (dataType) {
    case "rankings": table = "rankings"; break;
    case "mocks": table = "mock_picks"; break;
    case "source_dates": table = "source_dates"; break;
    default: return [];
  }

  // Page through every row: a single select stops at 1000 rows, which left
  // ranking sources out of the list. Rankings are scoped to the class through
  // its players; the other two tables carry draft_year.
  const classIds = table === "rankings" ? new Set(await classPlayerIds(supabase, draftYear)) : null;
  const sources = new Set<string>();
  for (let from = 0; ; from += 1000) {
    let query = supabase.from(table).select(classIds ? "source, player_id" : "source").order("id").range(from, from + 999);
    if (!classIds) query = query.eq("draft_year", draftYear);
    const { data, error } = await query;
    if (error || !data) break;
    for (const r of data as unknown as { source: string; player_id?: string }[]) {
      if (!classIds || (r.player_id && classIds.has(r.player_id))) sources.add(r.source);
    }
    if (data.length < 1000) break;
  }
  return [...sources].sort();
}
