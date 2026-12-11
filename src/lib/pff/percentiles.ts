// Percentile ranks for PFF metrics within one position group, shared by the
// PFF_Stats spreadsheet import (app/admin/upload/actions.ts) and the API sync.
//
// Stored percentile = 1 − rank / (n − 1) over values sorted ascending, ties
// sharing their average rank: the highest raw value gets 0.0 and the lowest
// 1.0. The colour helpers in lib/colors.ts read it that way and apply each
// stat's direction themselves.

export type ScoreWithPercentile = { value: string; percentile: number | null };

const round3 = (n: number) => Math.round(n * 1000) / 1000;

/**
 * @param group  playerId → { metric label → raw value as text }
 * @returns      playerId → { metric label → { value, percentile } }
 */
export function rankWithinGroup(
  group: Map<string, Record<string, string>>,
): Map<string, Record<string, ScoreWithPercentile>> {
  const out = new Map<string, Record<string, ScoreWithPercentile>>();
  const metrics = new Set<string>();
  for (const [id, scores] of group) {
    out.set(id, {});
    for (const k of Object.keys(scores)) metrics.add(k);
  }

  for (const metric of metrics) {
    const values: [string, number][] = [];
    for (const [id, scores] of group) {
      const raw = scores[metric];
      if (raw === undefined) continue;
      const n = parseFloat(raw);
      if (isNaN(n)) out.get(id)![metric] = { value: raw, percentile: null };
      else values.push([id, n]);
    }

    if (values.length < 2) {
      for (const [id, v] of values) out.get(id)![metric] = { value: String(v), percentile: null };
      continue;
    }

    values.sort((a, b) => a[1] - b[1]);
    const n = values.length;
    for (let i = 0; i < n;) {
      let j = i;
      while (j < n && values[j][1] === values[i][1]) j++;
      const percentile = round3(1 - (i + j - 1) / 2 / (n - 1));
      for (let k = i; k < j; k++) out.get(values[k][0])![metric] = { value: String(values[k][1]), percentile };
      i = j;
    }
  }
  return out;
}
