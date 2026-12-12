// Per-episode Analyze for podcast commentary.
//
// A podcast source (e.g. "First Draft Comments") is one commentary row per player
// whose sections are episodes, titled "YYYY-MM-DD — Episode title". Episodes are
// analyzed one at a time; each analyzed episode is recorded in
// players.analyzed_sources as episodeKey(source, title).
//
// No Next.js imports: used by both the server action and the player page.

import { PODCASTS } from "./config";

const PODCAST_SOURCES = new Set(PODCASTS.map((p) => p.sourceName));

export function isPodcastSource(source: string): boolean {
  return PODCAST_SOURCES.has(source);
}

/** The analyzed_sources entry for one episode of a podcast source. */
export function episodeKey(source: string, episodeTitle: string): string {
  return `${source}::${episodeTitle}`;
}

// Before per-episode Analyze, a podcast was analyzed whole and recorded under its
// source name alone. Those runs covered every episode published at the time, so
// such a marker counts for episodes dated on or before the day this changed.
const WHOLE_SOURCE_CUTOFF = "2026-12-12";

export function isEpisodeAnalyzed(
  analyzedSources: readonly string[],
  source: string,
  episodeTitle: string,
): boolean {
  if (analyzedSources.includes(episodeKey(source, episodeTitle))) return true;
  if (!analyzedSources.includes(source)) return false;
  const date = /^(\d{4}-\d{2}-\d{2})/.exec(episodeTitle)?.[1];
  return !date || date <= WHOLE_SOURCE_CUTOFF;
}
