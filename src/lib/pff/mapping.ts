// Which PFF reports to fetch, and how their columns become the board's
// pff_scores and alignments.
//
// Labels are the ones the PFF_Stats spreadsheet import writes
// (PFF_POSITION_COLUMNS / ALIGNMENT_COLUMNS in app/admin/upload/actions.ts), so
// colours, stat direction and profile layout treat API data and spreadsheet
// data the same way. Spreadsheet metrics with no usable API column are left out
// rather than approximated: RB zone / gap rushing grades, WR elusiveness, the
// "TD / INT" style ratios, and the QB intermediate / deep grades, deep and
// screen yards and WR/TE deep yards (passing-depth and receiving-depth exist
// but failed with 500/504 from PFF when this was written — add them here and
// to DETAIL_REPORTS once they answer).
//
// Seasons follow the draft class: for the 2027 class the latest season is 2026.
// Year grades are written as "2026 Grade", "2025 Grade", "2024 Grade"; snap
// alignments as { "2026": n, career: n }, career summed over up to five seasons.

import type { PositionTemplate } from "../position-templates";
import type { PffRow } from "./client";

export interface SyncTask {
  key: string;        // "defense:2026"
  report: string;
  season: number;
}

export interface Seasons {
  latest: number;
  grades: number[];   // newest first, three seasons
  career: number[];   // newest first, five seasons
}

export function seasonsFor(draftYear: number): Seasons {
  const latest = draftYear - 1;
  return {
    latest,
    grades: [latest, latest - 1, latest - 2],
    career: [latest, latest - 1, latest - 2, latest - 3, latest - 4],
  };
}

/** Reports used only for the latest season's detailed metrics. */
const DETAIL_REPORTS = [
  "passing", "rushing", "receiving", "blocking", "pass-blocking", "run-blocking",
  "defense", "run-defense", "pass-rush", "coverage",
  "passing-pressure", "coverage-scheme", "receiving-scheme",
];
/** Reports that carry a season grade, fetched for each of the three grade seasons. */
const GRADE_REPORTS = ["passing", "rushing", "receiving", "blocking", "defense"];
/** Reports that carry snap alignments, fetched for every career season. */
const ALIGNMENT_REPORTS = ["receiving", "blocking", "defense"];

export function planTasks(draftYear: number): SyncTask[] {
  const s = seasonsFor(draftYear);
  const want = new Map<string, SyncTask>();
  const add = (report: string, season: number) => want.set(`${report}:${season}`, { key: `${report}:${season}`, report, season });
  for (const r of DETAIL_REPORTS) add(r, s.latest);
  for (const season of s.grades) for (const r of GRADE_REPORTS) add(r, season);
  for (const season of s.career) for (const r of ALIGNMENT_REPORTS) add(r, season);
  return [...want.values()];
}

type Metric = [label: string, report: string, field: string];

/** The report and column holding each template's overall season grade. */
const SEASON_GRADE: Record<PositionTemplate, [report: string, field: string]> = {
  QB: ["passing", "gradesOffense"],
  RB: ["rushing", "gradesOffense"],
  WR: ["receiving", "gradesOffense"],
  TE: ["receiving", "gradesOffense"],
  OL: ["blocking", "gradesOffense"],
  OT: ["blocking", "gradesOffense"],
  IOL: ["blocking", "gradesOffense"],
  DT: ["defense", "gradesDefense"],
  EDGE: ["defense", "gradesDefense"],
  LB: ["defense", "gradesDefense"],
  CB: ["defense", "gradesDefense"],
  SAF: ["defense", "gradesDefense"],
};

const DL: Metric[] = [
  ["Pass Rush Grade", "pass-rush", "gradesPassRushDefense"],
  ["True Pass Rush", "pass-rush", "truePassSetGradesPassRushDefense"],
  ["PR Win Rate", "pass-rush", "passRushWinRate"],
  ["Run Def. Grade", "defense", "gradesRunDefense"],
  ["Run Stop %", "run-defense", "stopPercent"],
  ["Sacks", "defense", "sacks"],
  ["Hits", "defense", "hits"],
  ["Hurries", "defense", "hurries"],
  ["Batted Balls", "defense", "battedPasses"],
  ["Forced Fumbles", "defense", "forcedFumbles"],
  ["Tackling Grade", "defense", "gradesTackle"],
  ["Missed Tackle Rate", "defense", "missedTackleRate"],
  ["Total Pressures", "defense", "totalPressures"],
];

const OL: Metric[] = [
  ["Run Block Grade", "blocking", "gradesRunBlock"],
  ["Pass Block Grade", "blocking", "gradesPassBlock"],
  ["True Pass Set Grade", "pass-blocking", "truePassSetGradesPassBlock"],
  ["Pass Block Efficiency", "blocking", "pbe"],
  ["Zone Grade", "run-blocking", "zoneGradesRunBlock"],
  ["Gap Grade", "run-blocking", "gapGradesRunBlock"],
  ["Sacks Allowed", "blocking", "sacksAllowed"],
  ["Hits Allowed", "blocking", "hitsAllowed"],
  ["Hurries Allowed", "blocking", "hurriesAllowed"],
  ["Pressures Allowed", "blocking", "pressuresAllowed"],
  ["Penalties", "blocking", "penalties"],
];

export const METRICS: Record<PositionTemplate, Metric[]> = {
  CB: [
    ["Coverage Grade", "coverage", "gradesCoverageDefense"],
    ["Passer Rating", "coverage", "qbRatingAgainst"],
    ["Interceptions", "coverage", "interceptions"],
    ["Forced Incom.", "coverage", "forcedIncompletes"],
    ["Forced Inc. Rate", "coverage", "forcedIncompletionRate"],
    ["Dropped Picks", "coverage", "droppedInts"],
    ["Completion %", "coverage", "catchRate"],
    ["Man Coverage", "coverage-scheme", "manGradesCoverageDefense"],
    ["Zone Coverage", "coverage-scheme", "zoneGradesCoverageDefense"],
    ["% In Man", "coverage-scheme", "manSnapCountsCoveragePercent"],
    ["% In Zone", "coverage-scheme", "zoneSnapCountsCoveragePercent"],
    ["Coverage Stops", "coverage", "stops"],
    ["Tackling", "defense", "gradesTackle"],
    ["Missed Tackles", "defense", "missedTackles"],
    ["Missed Tackle Rate", "defense", "missedTackleRate"],
    ["Run Def Grade", "defense", "gradesRunDefense"],
  ],
  SAF: [
    ["Coverage Grade", "coverage", "gradesCoverageDefense"],
    ["Interceptions", "coverage", "interceptions"],
    ["Forced Inc. Rate", "coverage", "forcedIncompletionRate"],
    ["Passer Rating Alwd", "coverage", "qbRatingAgainst"],
    ["Coverage Stops", "coverage", "stops"],
    ["Run Def Grade", "defense", "gradesRunDefense"],
    ["Run Stops", "run-defense", "stops"],
    ["Tackling Grade", "defense", "gradesTackle"],
    ["Tackles", "defense", "tackles"],
    ["Assisted Tackles", "defense", "assists"],
    ["Missed Tackles", "defense", "missedTackles"],
    ["Missed Tackle Rate", "defense", "missedTackleRate"],
  ],
  DT: DL,
  EDGE: DL,
  LB: [
    ["Pass Rush Grade", "defense", "gradesPassRushDefense"],
    ["Run Def. Grade", "defense", "gradesRunDefense"],
    ["Run Stop %", "run-defense", "stopPercent"],
    ["Tackles", "defense", "tackles"],
    ["Tackling Grade", "defense", "gradesTackle"],
    ["Missed Tkl Rate", "defense", "missedTackleRate"],
    ["ADORT", "coverage", "avgDepthOfTarget"],
    ["Coverage", "coverage", "gradesCoverageDefense"],
    ["Coverage Stops", "coverage", "stops"],
    ["Completion %", "coverage", "catchRate"],
    ["Forced Inc Rate", "coverage", "forcedIncompletionRate"],
    ["Pass Rat. All.", "coverage", "qbRatingAgainst"],
  ],
  OL,
  OT: OL,
  IOL: OL,
  QB: [
    ["Passing Grade", "passing", "gradesPass"],
    ["No Pressure Grade", "passing-pressure", "noPressureGradesPass"],
    ["Pressure Grade", "passing-pressure", "pressureGradesPass"],
    ["Adjusted Comp %", "passing", "accuracyPercent"],
    ["Average DOT", "passing", "avgDepthOfTarget"],
    ["Big Time Throw", "passing", "bigTimeThrows"],
    ["TO Worthy Plays", "passing", "turnoverWorthyPlays"],
    ["Pressure to Sack", "passing", "pressureToSackRate"],
    ["Avg Time to Throw", "passing", "avgTimeToThrow"],
    ["Touchdowns", "passing", "touchdowns"],
    ["NFL Passer Rating", "passing", "qbRating"],
  ],
  RB: [
    ["Rushing Grade", "rushing", "gradesRun"],
    ["Elusiveness", "rushing", "elusiveRating"],
    ["YAC per Att.", "rushing", "ycoAttempt"],
    ["Missed Tkls For", "rushing", "avoidedTackles"],
    ["Runs of 15+", "rushing", "breakawayAttempts"],
    ["Yds per RR", "rushing", "yprr"],
    ["Breakaway %", "rushing", "breakawayPercent"],
    ["Drops", "receiving", "dropRate"],
    ["Explosive Runs(?)", "rushing", "explosive"],
    ["Fumbles", "rushing", "fumbles"],
    ["Ball Security Grade", "rushing", "gradesHandsFumble"],
    ["Pass Block Grade", "rushing", "gradesPassBlock"],
    ["Touchdowns", "rushing", "touchdowns"],
    ["Receiving Grade", "rushing", "gradesPassRoute"],
  ],
  WR: [
    ["Receiving Grade", "receiving", "gradesPassRoute"],
    ["Yards/ Routes Run", "receiving", "yprr"],
    ["Drop %", "receiving", "dropRate"],
    ["Contested Catch", "receiving", "contestedCatchRate"],
    ["Grade vs Man", "receiving-scheme", "manGradesPassRoute"],
    ["YAC/Reception", "receiving", "yardsAfterCatchPerReception"],
    ["Missed Tkls Forced", "receiving", "avoidedTackles"],
    ["ADOT", "receiving", "avgDepthOfTarget"],
    ["Touchdowns", "receiving", "touchdowns"],
  ],
  TE: [
    ["Receiving Grade", "receiving", "gradesPassRoute"],
    ["Drop %", "receiving", "dropRate"],
    ["Cont. Catch Ratio", "receiving", "contestedCatchRate"],
    ["Yards Per Route Run", "receiving", "yprr"],
    ["YAC Per Reception", "receiving", "yardsAfterCatchPerReception"],
    ["Missed Tkles Forced", "receiving", "avoidedTackles"],
    ["Pass Block Grade", "blocking", "gradesPassBlock"],
    ["Run Block Grade", "blocking", "gradesRunBlock"],
    ["Touchdowns", "receiving", "touchdowns"],
  ],
};

const COVERAGE_ALIGN: Metric[] = [
  ["D-Line", "defense", "snapCountsDl"],
  ["Slot", "defense", "snapCountsSlot"],
  ["Corner", "defense", "snapCountsCorner"],
  ["Box", "defense", "snapCountsBox"],
  ["Deep", "defense", "snapCountsFs"],
];
const DL_ALIGN: Metric[] = [
  ["A GAP", "defense", "snapCountsDlAGap"],
  ["B GAP", "defense", "snapCountsDlBGap"],
  ["Over Tackle", "defense", "snapCountsDlOverT"],
  ["Outside Tkl", "defense", "snapCountsDlOutsideT"],
  ["Off Ball", "defense", "snapCountsOffball"],
];
const OL_ALIGN: Metric[] = [
  ["LT", "blocking", "snapCountsLt"],
  ["LG", "blocking", "snapCountsLg"],
  ["C", "blocking", "snapCountsCe"],
  ["RG", "blocking", "snapCountsRg"],
  ["RT", "blocking", "snapCountsRt"],
];

export const ALIGNMENTS: Partial<Record<PositionTemplate, Metric[]>> = {
  CB: COVERAGE_ALIGN,
  LB: COVERAGE_ALIGN,
  SAF: COVERAGE_ALIGN.filter(([l]) => l !== "D-Line"),
  DT: DL_ALIGN,
  EDGE: DL_ALIGN,
  OL: OL_ALIGN,
  OT: OL_ALIGN,
  IOL: OL_ALIGN,
  WR: [["Slot", "receiving", "slotSnaps"], ["Wide", "receiving", "wideSnaps"]],
  TE: [["Slot Snaps", "receiving", "slotSnaps"], ["Inline Snaps", "receiving", "inlineSnaps"]],
};

/** Every column a staged row needs, per report, so staging stores a trimmed row. */
export function fieldsFor(report: string): Set<string> {
  const f = new Set([
    "playerId", "player", "position", "team", "teamName", "teamAbbreviation",
    "eligibleSeason", "draftSeason", "playerGameCount", "gamesPlayed",
  ]);
  const all = [
    ...Object.values(METRICS).flat(),
    ...Object.values(ALIGNMENTS).flat(),
    ...Object.values(SEASON_GRADE).map(([r, field]) => [field, r, field] as Metric),
  ];
  for (const [, r, field] of all) if (r === report) f.add(field);
  return f;
}

export function trimRow(row: PffRow, keep: Set<string>): PffRow {
  const out: Record<string, unknown> = {};
  for (const k of keep) if (row[k] !== undefined) out[k] = row[k];
  return out as PffRow;
}

export type RowLookup = (report: string, season: number) => PffRow | undefined;

export interface PlayerStats {
  scores: Record<string, string>;
  alignments: Record<string, Record<string, number | null>>;
}

const num = (v: unknown): number | null => {
  if (v === null || v === undefined || v === "") return null;
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? n : null;
};

/** Build one board player's pff_scores values and alignments from their PFF rows. */
export function buildPlayerStats(template: PositionTemplate, rowOf: RowLookup, seasons: Seasons): PlayerStats {
  const scores: Record<string, string> = {};

  const [gradeReport, gradeField] = SEASON_GRADE[template];
  for (const season of seasons.grades) {
    const v = num(rowOf(gradeReport, season)?.[gradeField]);
    if (v !== null) scores[`${season} Grade`] = String(v);
  }

  for (const [label, report, field] of METRICS[template]) {
    const v = num(rowOf(report, seasons.latest)?.[field]);
    if (v !== null) scores[label] = String(v);
  }

  const alignments: PlayerStats["alignments"] = {};
  for (const [label, report, field] of ALIGNMENTS[template] ?? []) {
    const latest = num(rowOf(report, seasons.latest)?.[field]);
    let career: number | null = null;
    for (const season of seasons.career) {
      const v = num(rowOf(report, season)?.[field]);
      if (v !== null) career = (career ?? 0) + v;
    }
    if (latest !== null || career !== null) alignments[label] = { [String(seasons.latest)]: latest, career };
  }

  return { scores, alignments };
}
