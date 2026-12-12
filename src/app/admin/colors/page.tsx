import { requireAdmin } from "@/lib/supabase-server";
import type { Metadata } from "next";

export const metadata: Metadata = { title: "Color Reference — Admin" };

/* ── Tier classes: the same strings src/lib/colors.ts returns ──────────── */

const ELITE = "text-grade-elite font-bold";
const GREAT = "text-grade-great font-semibold";
const GOOD  = "text-grade-good";
const BELOW = "text-grade-below";
const POOR  = "text-grade-poor";
const PLAIN = "text-ink";

/* ── Threshold data (mirrors src/lib/colors.ts normalizers) ────────────── */

const TIERS = [
  { label: "Elite",     pct: "≥ 90th", cls: "bg-grade-elite", text: ELITE },
  { label: "Great",     pct: "≥ 70th", cls: "bg-grade-great", text: GREAT },
  { label: "Good",      pct: "≥ 40th", cls: "bg-grade-good",  text: GOOD },
  { label: "Below Avg", pct: "≥ 20th", cls: "bg-grade-below", text: BELOW },
  { label: "Poor",      pct: "< 20th", cls: "bg-grade-poor",  text: POOR },
  { label: "Neutral",   pct: "—",      cls: "bg-ink",         text: PLAIN },
];

/* Each scale: the normalizer is (v - floor) / range → 0–1 percentile.
   We reverse-engineer the breakpoint values from the tier percentiles. */
function breakpoints(floor: number, range: number) {
  return {
    elite: +(floor + range * 0.90).toFixed(2),
    great: +(floor + range * 0.70).toFixed(2),
    good:  +(floor + range * 0.40).toFixed(2),
    below: +(floor + range * 0.20).toFixed(2),
  };
}

const SCALES = [
  { name: "PFF / ESPN / DraftBuzz", range: "0 – 100", examples: "25 Grade, ESPN, DraftBuzz", ...breakpoints(60, 35) },
  { name: "NFL.com",                range: "5.0 – 7.2", examples: "NFL, NFL.com",            ...breakpoints(5.8, 1.4) },
  { name: "Gridiron",               range: "6.0 – 9.0", examples: "Gridiron",                ...breakpoints(6.5, 2.0) },
  { name: "Rivals",                 range: "5.0 – 6.0", examples: "Rivals",                  ...breakpoints(5.5, 0.5) },
  { name: "24/7 Sports",            range: "80 – 100",  examples: "24/7 Sports, 247",        ...breakpoints(82, 16) },
  { name: "Bleacher Report",        range: "6.0 – 8.0", examples: "Bleacher, Bleacher Report",...breakpoints(6.0, 2.0) },
];

const LOWER_IS_BETTER: Record<string, string[]> = {
  "CB":      ["Comp. %", "Completion %", "Passer Rating", "Passer Rating Alwd", "Missed Tackles", "Missed Tkl Rate", "Missed Tackle Rate"],
  "DT / ED": ["Missed Tackle Rate", "Missed Tkl Rate"],
  "LB":      ["Completion %", "Pass Rat. All.", "Pass Rating All.", "Missed Tkl Rate"],
  "IOL / OT":["Penalties", "Hits Allowed", "Sacks Allowed", "Hurries Allowed", "Pressures Allowed", "Hits", "Sacks", "Hurries", "Pressures"],
  "SAF":     ["Missed Tackles", "Missed Tackle Rate", "Missed Tkl Rate", "Passer Rating Alwd"],
  "TE / WR": ["Drop %", "Missed Tkls"],
};

const NEUTRAL_STATS = [
  "Dropped Picks", "% In Man", "% In Zone", "ADORT", "ADOT",
  "TD / INT", "TD Allowed/Ints", "Recs/Tgts",
  "Tackles", "Assisted Tackles", "TDs", "Touchdowns",
  "Interceptions", "Picks", "Forced Incom.",
  "Coverage Stops", "Run Stops", "Batted Balls", "Forced Fumbles",
  "Total Pressures", "CCR", "Cont. Catch Ratio",
];

/* ── Per-position PFF stat inventory ─────────────────────────────────── */
type Dir = "higher" | "lower" | "neutral";
interface PffStat { metric: string; board?: string; dir: Dir; range: string; example: number }
interface PosGroup { pos: string; stats: PffStat[] }

const PFF_STATS_BY_POS: PosGroup[] = [
  { pos: "CB", stats: [
    { metric: "Coverage Grade",  board: "Cov. Grade",    dir: "higher",  range: "70 – 91",   example: 85.4 },
    { metric: "Forced Inc. Rate",board: "Forced Inc Rate",dir: "higher", range: "16 – 31",   example: 22.7 },
    { metric: "Man Coverage",                             dir: "higher",  range: "60 – 74",   example: 68.3 },
    { metric: "Zone Coverage",                            dir: "higher",  range: "72 – 75",   example: 73.5 },
    { metric: "Tackling",        board: "Tackling",      dir: "higher",  range: "68 – 79",   example: 74.1 },
    { metric: "Run Def Grade",   board: "Run. Def",      dir: "higher",  range: "74 – 89",   example: 81.2 },
    { metric: "Completion %",    board: "Comp. %",       dir: "lower",   range: "37 – 71",   example: 52.0 },
    { metric: "Passer Rating",                            dir: "lower",   range: "79 – 95",   example: 86.3 },
    { metric: "Missed Tackles",                           dir: "lower",   range: "5 – 12",    example: 8 },
    { metric: "Missed Tkl Rate", board: "Missed Tkl Rate",dir: "lower",  range: "7 – 14",    example: 10.5 },
    { metric: "Interceptions",   board: "Picks",         dir: "neutral", range: "0 – 4",     example: 2 },
    { metric: "Forced Incom.",                            dir: "neutral", range: "8 – 10",    example: 9 },
    { metric: "Dropped Picks",                            dir: "neutral", range: "0 – 1",     example: 1 },
    { metric: "% In Man",                                 dir: "neutral", range: "32 – 40",   example: 36.1 },
    { metric: "% In Zone",                                dir: "neutral", range: "49 – 59",   example: 54.2 },
    { metric: "Coverage Stops",                           dir: "neutral", range: "2 – 14",    example: 7 },
  ]},
  { pos: "SAF", stats: [
    { metric: "Coverage Grade",  board: "Cov. Grade",    dir: "higher",  range: "85 – 92",   example: 88.4 },
    { metric: "Forced Inc. Rate",board: "Forced Inc Rate",dir: "higher", range: "8 – 31",    example: 18.5 },
    { metric: "Run Def Grade",   board: "Run. Def",      dir: "higher",  range: "73 – 90",   example: 82.7 },
    { metric: "Tackling Grade",  board: "Tackling",      dir: "higher",  range: "61 – 89",   example: 77.3 },
    { metric: "Passer Rating Alwd", board: "Pass Rating All.", dir: "lower", range: "45 – 70", example: 56.2 },
    { metric: "Missed Tackles",                           dir: "lower",   range: "8 – 16",    example: 11 },
    { metric: "Missed Tackle Rate", board: "Missed Tkl Rate", dir: "lower", range: "8 – 17", example: 12.3 },
    { metric: "Interceptions",   board: "Picks",         dir: "neutral", range: "2 – 4",     example: 3 },
    { metric: "TD Allowed/Ints",                          dir: "neutral", range: "0/2 – 3/4", example: 0 },
    { metric: "Coverage Stops",                           dir: "neutral", range: "8 – 14",    example: 11 },
    { metric: "Run Stops",                                dir: "neutral", range: "12 – 22",   example: 16 },
    { metric: "Tackles",                                  dir: "neutral", range: "58 – 66",   example: 62 },
    { metric: "Assisted Tackles",                         dir: "neutral", range: "11 – 28",   example: 19 },
  ]},
  { pos: "ED", stats: [
    { metric: "Pass Rush Grade", board: "Pass Rush",     dir: "higher",  range: "70 – 94",   example: 84.1 },
    { metric: "True Pass Rush",  board: "Tr. Pass Rush", dir: "higher",  range: "65 – 94",   example: 79.6 },
    { metric: "PR Win Rate",     board: "PR Win Rate",   dir: "higher",  range: "9 – 24",    example: 16.3 },
    { metric: "Run Def. Grade",  board: "Run Def.",      dir: "higher",  range: "69 – 91",   example: 80.4 },
    { metric: "Run Stop %",      board: "Run Stop %",    dir: "higher",  range: "3 – 13",    example: 7.8 },
    { metric: "Tackling Grade",                           dir: "higher",  range: "50 – 80",   example: 65.2 },
    { metric: "Missed Tackle Rate",                       dir: "lower",   range: "8 – 23",    example: 14.5 },
    { metric: "Sacks",           board: "Sacks",         dir: "lower",   range: "3 – 12",    example: 7 },
    { metric: "Hits",            board: "Hits",          dir: "lower",   range: "2 – 13",    example: 6 },
    { metric: "Hurries",                                  dir: "lower",   range: "9 – 46",    example: 24 },
    { metric: "Total Pressures",                          dir: "neutral", range: "21 – 61",   example: 38 },
    { metric: "Batted Balls",                             dir: "neutral", range: "0 – 3",     example: 1 },
    { metric: "Forced Fumbles",                           dir: "neutral", range: "0 – 3",     example: 1 },
  ]},
  { pos: "DT", stats: [
    { metric: "Pass Rush Grade", board: "Pass Rush",     dir: "higher",  range: "58 – 77",   example: 68.4 },
    { metric: "True Pass Rush",  board: "Tr. Pass Rush", dir: "higher",  range: "60 – 75",   example: 67.3 },
    { metric: "PR Win Rate",     board: "PR Win Rate",   dir: "higher",  range: "4 – 11",    example: 7.2 },
    { metric: "Run Def. Grade",  board: "Run Def.",      dir: "higher",  range: "69 – 91",   example: 79.8 },
    { metric: "Run Stop %",      board: "Run Stop %",    dir: "higher",  range: "5 – 14",    example: 9.3 },
    { metric: "Tackling Grade",                           dir: "higher",  range: "25 – 66",   example: 45.6 },
    { metric: "Missed Tackle Rate",                       dir: "lower",   range: "10 – 50",   example: 22.0 },
    { metric: "Sacks",           board: "Sacks",         dir: "lower",   range: "0 – 5",     example: 2 },
    { metric: "Hits",            board: "Hits",          dir: "lower",   range: "0 – 4",     example: 2 },
    { metric: "Hurries",                                  dir: "lower",   range: "3 – 22",    example: 11 },
    { metric: "Total Pressures",                          dir: "neutral", range: "3 – 30",    example: 14 },
    { metric: "Batted Balls",                             dir: "neutral", range: "0 – 2",     example: 1 },
    { metric: "Forced Fumbles",                           dir: "neutral", range: "0",         example: 0 },
  ]},
  { pos: "LB", stats: [
    { metric: "Pass Rush Grade", board: "Pass Rush",     dir: "higher",  range: "58 – 82",   example: 70.1 },
    { metric: "Run Def. Grade",  board: "Run Def.",      dir: "higher",  range: "80 – 95",   example: 87.3 },
    { metric: "Run Stop %",      board: "Run Stop %",    dir: "higher",  range: "6 – 15",    example: 10.8 },
    { metric: "Tackling Grade",  board: "Tackling",      dir: "higher",  range: "58 – 92",   example: 76.4 },
    { metric: "Coverage",        board: "Coverage",      dir: "higher",  range: "51 – 92",   example: 71.5 },
    { metric: "Forced Inc Rate",                          dir: "higher",  range: "0 – 7",     example: 3.5 },
    { metric: "Completion %",                             dir: "lower",   range: "67 – 87",   example: 77.2 },
    { metric: "Pass Rat. All.",  board: "Pass Rating All.", dir: "lower", range: "62 – 115",  example: 88.5 },
    { metric: "Missed Tkl Rate",                          dir: "lower",   range: "5 – 16",    example: 9.4 },
    { metric: "Tackles",         board: "Tackles",       dir: "neutral", range: "37 – 94",   example: 65 },
    { metric: "ADORT",                                    dir: "neutral", range: "1.9 – 3.3", example: 2.6 },
    { metric: "Coverage Stops",                           dir: "neutral", range: "9 – 27",    example: 16 },
    { metric: "Recs/Tgts",                                dir: "neutral", range: "—",         example: 0 },
    { metric: "TD / INT",                                 dir: "neutral", range: "0/2 – 2/4", example: 0 },
  ]},
  { pos: "OT", stats: [
    { metric: "Run Block Grade", board: "Run Blk",       dir: "higher",  range: "62 – 83",   example: 74.5 },
    { metric: "Pass Block Grade",board: "Pass Blk",      dir: "higher",  range: "62 – 93",   example: 78.3 },
    { metric: "True Pass Set",   board: "True Pass",     dir: "higher",  range: "60 – 89",   example: 75.6 },
    { metric: "Pass Block Efficiency", board: "Pass Blk Eff", dir: "higher", range: "98 – 99", example: 98.8 },
    { metric: "Zone Grade",      board: "Zone",          dir: "higher",  range: "65 – 87",   example: 76.0 },
    { metric: "Gap Grade",       board: "Gap",           dir: "higher",  range: "54 – 80",   example: 66.5 },
    { metric: "Sacks Allowed",   board: "Sacks",         dir: "lower",   range: "0 – 3",     example: 1 },
    { metric: "Hits Allowed",    board: "Hits",          dir: "lower",   range: "0 – 3",     example: 1 },
    { metric: "Hurries Allowed", board: "Hurries",       dir: "lower",   range: "5 – 13",    example: 8 },
    { metric: "Pressures Allowed", board: "Pressures",   dir: "lower",   range: "5 – 15",    example: 10 },
    { metric: "Penalties",       board: "Penalties",     dir: "lower",   range: "2 – 7",     example: 4 },
  ]},
  { pos: "IOL", stats: [
    { metric: "Run Block Grade", board: "Run Blk",       dir: "higher",  range: "63 – 87",   example: 75.0 },
    { metric: "Pass Block Grade",board: "Pass Blk",      dir: "higher",  range: "65 – 87",   example: 76.1 },
    { metric: "True Pass Set",   board: "True Pass",     dir: "higher",  range: "54 – 91",   example: 72.4 },
    { metric: "Pass Block Efficiency", board: "Pass Blk Eff", dir: "higher", range: "98 – 99", example: 98.5 },
    { metric: "Zone Grade",      board: "Zone",          dir: "higher",  range: "64 – 93",   example: 78.5 },
    { metric: "Gap Grade",       board: "Gap",           dir: "higher",  range: "57 – 71",   example: 63.9 },
    { metric: "Sacks Allowed",   board: "Sacks",         dir: "lower",   range: "0 – 3",     example: 1 },
    { metric: "Hits Allowed",    board: "Hits",          dir: "lower",   range: "0 – 3",     example: 1 },
    { metric: "Hurries Allowed", board: "Hurries",       dir: "lower",   range: "2 – 15",    example: 7 },
    { metric: "Pressures Allowed", board: "Pressures",   dir: "lower",   range: "4 – 20",    example: 11 },
    { metric: "Penalties",       board: "Penalties",     dir: "lower",   range: "1 – 9",     example: 4 },
  ]},
  { pos: "WR", stats: [
    { metric: "Receiving Grade", board: "Receiving",     dir: "higher",  range: "79 – 91",   example: 85.3 },
    { metric: "Yards/ Routes Run", board: "Y/RR",        dir: "higher",  range: "2.3 – 3.1", example: 2.68 },
    { metric: "Contested Catch", board: "Contested",     dir: "higher",  range: "44 – 86",   example: 65.0 },
    { metric: "Grade vs Man",    board: "Vs. Man",       dir: "higher",  range: "75 – 90",   example: 82.4 },
    { metric: "YAC/Reception",   board: "YAC/ Rec",     dir: "higher",  range: "4.3 – 6.4", example: 5.3 },
    { metric: "Elusiveness",                              dir: "higher",  range: "36 – 51",   example: 43.5 },
    { metric: "Deep Yards",                               dir: "higher",  range: "115 – 453", example: 284 },
    { metric: "Drop %",          board: "Drop %",        dir: "lower",   range: "0 – 4",     example: 2.1 },
    { metric: "Missed Tkls Forced", board: "Missed Tkls",dir: "lower",   range: "6 – 21",    example: 12 },
    { metric: "ADOT",                                     dir: "neutral", range: "7.7 – 14.6",example: 11.2 },
    { metric: "Touchdowns",                               dir: "neutral", range: "4 – 11",    example: 7 },
  ]},
  { pos: "TE", stats: [
    { metric: "Receiving Grade", board: "Rec. Gr.",      dir: "higher",  range: "65 – 85",   example: 75.1 },
    { metric: "Pass Block Grade",board: "Pass Blk",      dir: "higher",  range: "62 – 77",   example: 69.4 },
    { metric: "Run Block Grade",                          dir: "higher",  range: "51 – 68",   example: 59.7 },
    { metric: "Yards Per Route Run",                      dir: "higher",  range: "1.1 – 2.6", example: 1.80 },
    { metric: "YAC Per Reception", board: "YAC/ Rec",    dir: "higher",  range: "4.8 – 6.1", example: 5.5 },
    { metric: "Drop %",          board: "Drop %",        dir: "lower",   range: "0 – 12",    example: 5.8 },
    { metric: "Missed Tkles Forced", board: "Missed Tkls", dir: "lower", range: "2 – 9",     example: 5 },
    { metric: "Cont. Catch Ratio", board: "CCR",         dir: "neutral", range: "41 – 80",   example: 60.6 },
    { metric: "Touchdowns",      board: "TDs",           dir: "neutral", range: "0 – 8",     example: 4 },
  ]},
];

/* helper: compute PFF grade color for an example value + direction */
function pffExampleColor(value: number, dir: Dir): string {
  if (dir === "neutral") return PLAIN;
  // Use pct100 scale for grade-like values, skip direction flip for display
  const raw = Math.max(0, Math.min(1, (value - 60) / 35));
  const pct = dir === "lower" ? 1 - raw : raw;
  if (pct >= 0.90) return ELITE;
  if (pct >= 0.70) return GREAT;
  if (pct >= 0.40) return GOOD;
  if (pct >= 0.20) return BELOW;
  return POOR;
}

const DIR_BADGE: Record<Dir, { cls: string; icon: string; label: string }> = {
  higher:  { cls: "text-ink",    icon: "↑", label: "Higher" },
  lower:   { cls: "text-accent", icon: "↓", label: "Lower" },
  neutral: { cls: "text-muted",  icon: "—", label: "Neutral" },
};

/* ── Shared styles ─────────────────────────────────────────────────────── */

const SECTION = "border-t border-ink pt-4";
const H2 = "label-caps text-[13px] text-ink";
const INTRO = "mt-1 mb-4 max-w-3xl font-serif text-sm italic text-muted";
const TABLE = "w-full border-collapse text-left font-serif tabular-nums";
const HEAD_ROW = "border-b-[1.5px] border-ink";
const TH = "label-caps pb-2 pr-3 text-[11px] font-semibold text-muted";
const TBODY = "[&>tr:last-child]:border-b-[1.5px] [&>tr:last-child]:border-ink";
const ROW = "board-row border-b border-rule";
const DIR_CHIP = "label-caps inline-flex items-center gap-1 border border-current px-1.5 py-0.5 text-[11px]";

/* ── Page ──────────────────────────────────────────────────────────────── */

export default async function ColorsPage() {
  await requireAdmin();
  return (
    <div>
      <header className="mb-6">
        <p className="label-caps text-xs tracking-[0.14em] text-accent">Admin · Site</p>
        <h1 className="mt-2 font-serif text-[32px] sm:text-[40px] font-normal leading-tight tracking-[-0.015em] text-ink">Color System Reference</h1>
        <p className="mt-1 max-w-3xl font-serif text-base italic text-muted">
          How grades, PFF scores, and ratings are color-coded across the app.
        </p>
      </header>

      <div className="space-y-10">
        {/* ── Tier Legend ──────────────────────────────────────────────── */}
        <section className={SECTION}>
          <h2 className={H2}>Color Tiers</h2>
          <dl className="mt-4 grid grid-cols-2 gap-x-6 gap-y-6 sm:grid-cols-3 lg:grid-cols-6">
            {TIERS.map((t) => (
              <div key={t.label}>
                <div className={`mb-2 h-2 ${t.cls}`} aria-hidden="true" />
                <dt className={`font-serif text-lg leading-tight ${t.text}`}>{t.label}</dt>
                <dd className="label-caps mt-1 text-[11px] text-muted">Percentile {t.pct}</dd>
                <dd className="mt-0.5 font-mono text-[11px] text-muted">{t.text}</dd>
              </div>
            ))}
          </dl>
        </section>

        {/* ── Grade Scale Breakpoints ──────────────────────────────────── */}
        <section className={SECTION}>
          <h2 className={H2}>Grade Scale Breakpoints</h2>
          <p className={INTRO}>
            Each source uses a different numeric range. These are the raw values where color tiers change.
          </p>
          <div className="overflow-x-auto">
            <table className={`${TABLE} min-w-[600px]`}>
              <thead>
                <tr className={HEAD_ROW}>
                  <th scope="col" className={TH}>Source</th>
                  <th scope="col" className={TH}>Scale</th>
                  <th scope="col" className={`${TH} text-center`}>
                    <span className="text-grade-poor">Poor</span>
                  </th>
                  <th scope="col" className={`${TH} text-center`}>
                    <span className="text-grade-below">Below&nbsp;Avg</span>
                  </th>
                  <th scope="col" className={`${TH} text-center`}>
                    <span className="text-grade-good">Good</span>
                  </th>
                  <th scope="col" className={`${TH} text-center`}>
                    <span className="text-grade-great">Great</span>
                  </th>
                  <th scope="col" className={`${TH} text-center`}>
                    <span className="text-grade-elite">Elite</span>
                  </th>
                </tr>
              </thead>
              <tbody className={TBODY}>
                {SCALES.map((s) => (
                  <tr key={s.name} className={ROW}>
                    <td className="py-2.5 pr-3">
                      <span className="text-[15px] font-semibold text-ink">{s.name}</span>
                      <span className="label-caps mt-0.5 block text-[11px] text-muted">{s.examples}</span>
                    </td>
                    <td className="py-2.5 pr-3 text-[15px] text-muted">{s.range}</td>
                    <td className={`py-2.5 pr-3 text-center text-[15px] ${POOR}`}>&lt; {s.below}</td>
                    <td className={`py-2.5 pr-3 text-center text-[15px] ${BELOW}`}>{s.below}+</td>
                    <td className={`py-2.5 pr-3 text-center text-[15px] ${GOOD}`}>{s.good}+</td>
                    <td className={`py-2.5 pr-3 text-center text-[15px] ${GREAT}`}>{s.great}+</td>
                    <td className={`py-2.5 pr-3 text-center text-[15px] ${ELITE}`}>{s.elite}+</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        {/* ── Live Sample Values ────────────────────────────────────────── */}
        <section className={SECTION}>
          <h2 className={H2}>Live Examples</h2>
          <p className={INTRO}>
            Sample values for each source showing the exact color they produce.
          </p>
          <div className="grid grid-cols-1 gap-x-8 gap-y-6 sm:grid-cols-2 lg:grid-cols-3">
            {SCALES.map((s) => {
              const samples = [s.elite + 1, s.great, s.good, s.below, s.below - (s.great - s.good)].map(
                (v) => +v.toFixed(2)
              );
              return (
                <div key={s.name} className="border-t border-rule pt-2">
                  <h3 className="mb-1.5 font-serif text-base font-semibold text-ink">{s.name}</h3>
                  <div className="divide-y divide-rule">
                    {samples.map((v) => {
                      const pctVal =
                        s.name.includes("PFF") || s.name.includes("ESPN") || s.name.includes("DraftBuzz")
                          ? (v - 60) / 35
                          : s.name.includes("NFL")
                          ? (v - 5.8) / 1.4
                          : s.name.includes("Gridiron")
                          ? (v - 6.5) / 2.0
                          : s.name.includes("Rivals")
                          ? (v - 5.5) / 0.5
                          : s.name.includes("24/7")
                          ? (v - 82) / 16
                          : (v - 6.0) / 2.0;
                      const pct = Math.max(0, Math.min(1, pctVal));
                      const tier =
                        pct >= 0.9 ? ELITE
                        : pct >= 0.7 ? GREAT
                        : pct >= 0.4 ? GOOD
                        : pct >= 0.2 ? BELOW
                        : POOR;
                      return (
                        <div key={v} className="flex items-center justify-between py-1 font-serif text-[15px] tabular-nums">
                          <span className="text-muted">{v}</span>
                          <span className={tier}>{v}</span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* ── PFF Stats by Position ────────────────────────────────────── */}
        <section className={SECTION}>
          <h2 className={H2}>PFF Stat Color Reference — By Position</h2>
          <p className="mt-1 mb-3 max-w-3xl font-serif text-sm italic text-muted">
            Every PFF metric, its direction, range, and the color it produces.
            The &quot;Board&quot; column shows the abbreviated label used on position boards when it differs from the profile name.
          </p>
          <div className="mb-6 flex flex-wrap items-center gap-3">
            <span className={`${DIR_CHIP} text-ink`}>↑ Higher is Better</span>
            <span className={`${DIR_CHIP} text-accent`}>↓ Lower is Better <span className="font-serif text-xs font-normal normal-case tracking-normal italic text-muted">(color inverted)</span></span>
            <span className={`${DIR_CHIP} text-muted`}>— Neutral <span className="font-serif text-xs font-normal normal-case tracking-normal italic">(plain ink)</span></span>
          </div>

          <div className="space-y-8">
            {PFF_STATS_BY_POS.map((group) => (
              <div key={group.pos}>
                <h3 className="mb-2 flex items-baseline gap-3">
                  <span className="label-caps text-[15px] text-ink">{group.pos}</span>
                  <span className="font-serif text-sm italic text-muted">{group.stats.length} metrics</span>
                </h3>
                <div className="overflow-x-auto">
                  <table className={`${TABLE} min-w-[560px]`}>
                    <thead>
                      <tr className={HEAD_ROW}>
                        <th scope="col" className={TH}>Metric (Profile)</th>
                        <th scope="col" className={TH}>Board Label</th>
                        <th scope="col" className={`${TH} text-center`}>Direction</th>
                        <th scope="col" className={`${TH} text-center`}>Typical Range</th>
                        <th scope="col" className={`${TH} text-center`}>Example</th>
                      </tr>
                    </thead>
                    <tbody className={TBODY}>
                      {group.stats.map((s) => {
                        const badge = DIR_BADGE[s.dir];
                        return (
                          <tr key={s.metric} className={ROW}>
                            <td className="py-1.5 pr-3 text-[15px] text-ink">{s.metric}</td>
                            <td className="py-1.5 pr-3 text-[15px] text-muted">{s.board || "—"}</td>
                            <td className="py-1.5 pr-3 text-center">
                              <span className={`${DIR_CHIP} ${badge.cls}`}>
                                {badge.icon} {badge.label}
                              </span>
                            </td>
                            <td className="py-1.5 pr-3 text-center text-[15px] text-muted">{s.range}</td>
                            <td className="py-1.5 pr-3 text-center">
                              <span className={`text-[15px] ${pffExampleColor(s.example, s.dir)}`}>{s.example}</span>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            ))}
          </div>

          <div className="mt-8 max-w-3xl space-y-2 border-t border-rule pt-4 font-serif text-[15px] leading-relaxed text-ink">
            <p><strong className="font-semibold text-ink">How direction affects coloring:</strong></p>
            <p>
              <span className="font-semibold text-ink">↑ Higher is Better</span> — Raw value mapped to 0–100 PFF scale, higher percentile = better color.
              A Coverage Grade of 90+ → <span className={ELITE}>Elite (blue)</span>.
            </p>
            <p>
              <span className="font-semibold text-accent">↓ Lower is Better</span> — Scale is <em>inverted</em>. A low Completion % allowed (37%) →
              <span className={ELITE}> Elite (blue)</span>, while a high Completion % allowed (71%) →
              <span className={POOR}> Poor (red)</span>.
            </p>
            <p>
              <span className="text-muted">— Neutral</span> — No color applied. These are context stats (snap counts, raw totals) with no inherent
              good/bad direction. Always shown in plain <span className={PLAIN}>ink</span>.
            </p>
          </div>
        </section>

        {/* ── Name Variants ─────────────────────────────────────────────── */}
        <section className={SECTION}>
          <h2 className={H2}>PFF Metric Name Variants</h2>
          <p className={INTRO}>
            Some metrics appear under different names in profiles vs boards. The color system matches on all known variants.
          </p>
          <div className="overflow-x-auto">
            <table className={`${TABLE} min-w-[640px]`}>
              <thead>
                <tr className={HEAD_ROW}>
                  <th scope="col" className={TH}>Concept</th>
                  <th scope="col" className={TH}>Profile Variant(s)</th>
                  <th scope="col" className={TH}>Board Variant(s)</th>
                  <th scope="col" className={`${TH} text-center`}>Direction</th>
                </tr>
              </thead>
              <tbody className={`${TBODY} text-[15px]`}>
                {[
                  { concept: "Missed Tackle Rate", profile: "Missed Tackle Rate, Missed Tkl Rate", board: "Missed Tkl Rate", dir: "lower" as Dir },
                  { concept: "Missed Tackles Forced", profile: "Missed Tkles Forced, Missed Tkls Forced", board: "Missed Tkls", dir: "lower" as Dir },
                  { concept: "Passer Rating Allowed", profile: "Passer Rating Alwd, Pass Rat. All.", board: "Pass Rating All.", dir: "lower" as Dir },
                  { concept: "Run Defense Grade", profile: "Run Def Grade, Run Def. Grade", board: "Run. Def, Run Def.", dir: "higher" as Dir },
                  { concept: "Yards Per Route Run", profile: "Yards Per Route Run, Yards/ Routes Run", board: "Y/RR", dir: "higher" as Dir },
                  { concept: "Yearly Grade", profile: "25 Grade, 2025 Grade, 24 Grade, etc.", board: "—", dir: "higher" as Dir },
                  { concept: "OL Pressure (Sacks)", profile: "Sacks Allowed", board: "Sacks", dir: "lower" as Dir },
                  { concept: "DL Pressure (Sacks)", profile: "Sacks", board: "Sacks", dir: "lower" as Dir },
                ].map((row) => {
                  const badge = DIR_BADGE[row.dir];
                  return (
                    <tr key={row.concept} className={ROW}>
                      <td className="py-1.5 pr-3 font-semibold text-ink">{row.concept}</td>
                      <td className="py-1.5 pr-3 text-muted">{row.profile}</td>
                      <td className="py-1.5 pr-3 text-muted">{row.board}</td>
                      <td className="py-1.5 pr-3 text-center">
                        <span className={`${DIR_CHIP} ${badge.cls}`}>
                          {badge.icon} {badge.label}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>

        {/* ── Percentile Context ────────────────────────────────────────── */}
        <section className={SECTION}>
          <h2 className={H2}>Percentile Sources</h2>
          <p className={INTRO}>
            PFF scores have percentile data that drives coloring. The meaning differs by context.
          </p>
          <div className="grid grid-cols-1 gap-x-8 gap-y-6 sm:grid-cols-2">
            <div className="border-t border-rule pt-3">
              <h3 className="mb-1 font-serif text-base font-semibold text-ink">Position Boards</h3>
              <p className="font-serif text-[15px] leading-relaxed text-ink">
                Percentiles are pre-computed within each board group (e.g. all 20 CBs).
                <span className={GREAT}> 1.0 = best</span>,
                <span className={POOR}> 0.0 = worst</span>.
                Already corrected for stat direction — lower-is-better stats have their percentiles flipped in the data.
              </p>
            </div>
            <div className="border-t border-rule pt-3">
              <h3 className="mb-1 font-serif text-base font-semibold text-ink">Player Profiles</h3>
              <p className="font-serif text-[15px] leading-relaxed text-ink">
                Percentiles are naive rank across all players at the position.
                <span className={GREAT}> 0.0 = highest raw value</span>,
                <span className={POOR}> 1.0 = lowest raw value</span>.
                The color system flips for higher-is-better stats and keeps as-is for lower-is-better stats.
              </p>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
