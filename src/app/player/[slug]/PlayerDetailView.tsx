"use client";

import { useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { formatProjection } from "@/components/BoardTable";
import { normalizePosition } from "@/lib/types";
import type { PlayerProfile } from "@/lib/types";
import { getPffColorForProfile, getPffColorByValue, getGradeColor, getDraftBuzzGradeColor, parseGradeValue, PLAIN } from "@/lib/colors";
import { analyzeCommentary, analyzeEpisode } from "@/app/admin/player/analyzeCommentary";
import { episodeKey, isEpisodeAnalyzed, isPodcastSource } from "@/lib/podcast/episodes";

type Tab = "overview" | "scouting";

// ─── Shared type styles ──────────────────────────────────────────────────────

/** Small-caps section heading under an ink rule (add a text colour). */
const headingRule = "label-caps border-t border-ink pt-3 text-[13px]";
const sectionHeading = `${headingRule} text-ink`;
/** Larger serif heading for the parts of the scouting tab. */
const serifHeading = "border-t border-ink pt-3 font-serif text-2xl font-semibold text-ink";
/** Long-form scouting text, set for reading. */
const readingText = "commentary-text max-w-[70ch] font-serif text-[17px] sm:text-lg leading-[1.7] text-ink";
const emptyText = "py-2 font-serif text-base italic text-muted";
/** Column heads of the small tables inside a section. */
const miniTh = "label-caps pb-1 pt-2 text-left text-[11px] font-semibold text-muted";

function Dash() {
  return <span className="text-muted">—</span>;
}

/** "TBD", "N/A", "—" and the like: a value nobody has filled in yet. */
function isPlaceholder(v: unknown): boolean {
  return v == null || /^\s*(tbd|n\/?a|none|unknown|-+|—)?\s*\.?\s*$/i.test(String(v));
}

/**
 * The comparison itself, without the reasoning some sources add after it:
 * "Hollywood Brown. Like Brown, Williams is…" → "Hollywood Brown",
 * "Matt Ryan with mobility" → "Matt Ryan". A period ends the comp only when a
 * new sentence follows, and never after an initial or Jr./Sr./St., so
 * "A.J. Brown", "Amon-Ra St. Brown" and "T.J. Watt, Josh Uche" stay whole.
 */
function shortComp(comp: string): string {
  const notAbbrev = String.raw`(?<!\b[A-Za-z])(?<!\b(?:Jr|Sr|St|JR|SR|ST))`;
  const sentence = comp.match(new RegExp(String.raw`^.*?${notAbbrev}\.(?=\s+[A-Z])`));
  const first = (sentence ? sentence[0] : comp).split(/\s+with\s+/i)[0];
  return first.replace(new RegExp(String.raw`${notAbbrev}\.\s*$`), "").trim() || comp.trim();
}

/** A section of the overview: ink rule, small-caps heading, then its lines. */
function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mb-10 break-inside-avoid">
      <h2 className={sectionHeading}>{title}</h2>
      <div className="mt-1">{children}</div>
    </section>
  );
}

/** One hairline-ruled label / value line inside a <dl>. */
function Row({
  label,
  value,
  valueClass = "",
  note,
}: {
  label: ReactNode;
  value: ReactNode;
  valueClass?: string;
  note?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-4 border-b border-rule py-1.5 text-base">
      <dt className="min-w-0 text-muted">{label}</dt>
      <dd className={`text-right tabular-nums ${valueClass}`}>{value}</dd>
      {note ? <dd className="w-full text-right text-[13px] italic leading-snug text-muted">{note}</dd> : null}
    </div>
  );
}

/** Grid columns for the key stats, by how many are shown (whole class names, so Tailwind sees them). */
const STAT_COLS: Record<number, string> = { 0: "grid-cols-1", 1: "grid-cols-1", 2: "grid-cols-2", 3: "grid-cols-3" };
const LG_STAT_COLS: Record<number, string> = {
  1: "lg:grid-cols-1", 2: "lg:grid-cols-2", 3: "lg:grid-cols-3", 4: "lg:grid-cols-4",
  5: "lg:grid-cols-5", 6: "lg:grid-cols-6", 7: "lg:grid-cols-7", 8: "lg:grid-cols-8",
};

/** A plain ruled line of "Source: value" pairs under the header (comps, round projections). */
function SourceLine({ label, items }: { label: string; items: [string, ReactNode][] }) {
  return (
    <div className="flex flex-col gap-1 border-b border-rule py-3 sm:flex-row sm:items-baseline sm:gap-6">
      <p className="label-caps w-36 shrink-0 text-[11px] text-muted">{label}</p>
      <p className="flex flex-wrap gap-x-6 gap-y-1 font-serif text-[17px] text-ink">
        {items.map(([source, value]) => (
          <span key={source}>
            <span className="text-muted">{source}:</span> <span className="font-semibold">{value}</span>
          </span>
        ))}
      </p>
    </div>
  );
}

export default function PlayerDetailView({ profile, isAdmin = false }: { profile: PlayerProfile; isAdmin?: boolean }) {
  const [activeTab, setActiveTab] = useState<Tab>("overview");
  const p = profile;

  const tabs: { key: Tab; label: string }[] = [
    { key: "overview", label: "Overview" },
    { key: "scouting", label: "Scouting Reports" },
  ];

  const eyebrow = [normalizePosition(p.position), p.college].filter(Boolean).join(" · ");
  const projection = p.projected_round ? formatProjection(p.projected_round) ?? p.projected_round : null;

  const stats = [
    { label: "Height", value: p.height },
    { label: "Weight", value: p.weight ? `${p.weight} lbs` : null },
    { label: "Age", value: p.age?.toFixed(1) },
    { label: "Year", value: p.year },
    { label: "Games", value: p.games?.toString() },
    { label: "Snaps", value: p.snaps?.toLocaleString() },
    { label: "Scheme", value: p.ideal_scheme },
    { label: "Role", value: p.projected_role },
  ];

  // Visitors don't see values nobody has filled in yet ("TBD", "N/A"); the admin does.
  const shown = (v: unknown) => (isAdmin ? !!v : !isPlaceholder(v));
  const statsShown = stats.filter((s) => isAdmin || !isPlaceholder(s.value));
  const comps: [string, ReactNode][] = Object.entries(p.player_comps)
    .filter(([, comp]) => shown(comp))
    .map(([source, comp]) => [source, shortComp(comp)]);
  const roundProjections: [string, ReactNode][] = Object.entries(p.projected_round_by_source).filter(([, v]) => shown(v));

  return (
    <div>
      {/* Back link + admin edit */}
      <div className="mb-8 flex items-center justify-between gap-4">
        <Link
          href="/"
          className="label-caps inline-flex items-center gap-1.5 text-[13px] text-muted transition-colors hover:text-accent"
        >
          <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" /></svg>
          Back to Board
        </Link>
        {isAdmin && (
          <Link
            href={`/admin/player/${p.slug}`}
            className="label-caps border border-ink px-3 py-1.5 text-[13px] text-ink transition-colors hover:bg-paper-deep"
          >
            Edit Profile
          </Link>
        )}
      </div>

      {/* Player header */}
      <header>
        {eyebrow && <p className="label-caps text-xs tracking-[0.14em] text-accent">{eyebrow}</p>}
        <h1 className="mt-2.5 break-words font-serif text-[44px] sm:text-[60px] font-normal leading-[1.02] tracking-[-0.02em] text-ink">
          {p.name}
        </h1>
        {projection && (
          <p className="mt-3 font-serif text-xl sm:text-2xl italic text-muted">
            Projected: <span className="text-ink">{projection}</span>
          </p>
        )}
      </header>

      {/* Key stats: one ruled row (rows of four on narrower screens) */}
      <dl className={`mt-8 grid ${statsShown.length >= 4 ? "grid-cols-4" : STAT_COLS[statsShown.length]} border-t-[1.5px] border-b border-ink ${LG_STAT_COLS[statsShown.length] ?? "lg:grid-cols-8"}`}>
        {statsShown.map((s, i) => (
          <div
            key={s.label}
            className={[
              "min-w-0 border-rule py-3 pr-2",
              i % 4 !== 0 ? "border-l pl-3" : i > 0 ? "lg:border-l lg:pl-3" : "",
              i < 4 && statsShown.length > 4 ? "border-b lg:border-b-0" : "",
            ].join(" ")}
          >
            <dt className="label-caps text-[11px] text-muted">{s.label}</dt>
            <dd
              className={`mt-1 break-words font-serif text-lg leading-tight tabular-nums sm:text-[22px] ${
                s.value ? "text-ink" : "italic text-muted"
              }`}
            >
              {s.value || "TBD"}
            </dd>
          </div>
        ))}
      </dl>

      {/* Player comps */}
      {comps.length > 0 && <SourceLine label="Comps" items={comps} />}

      {/* Round projections */}
      {roundProjections.length > 0 && <SourceLine label="Round Projections" items={roundProjections} />}

      {/* Tab navigation */}
      <nav aria-label="Profile sections" className="mt-10 flex flex-wrap gap-x-7 border-b border-rule">
        {tabs.map((t) => (
          <button
            key={t.key}
            type="button"
            aria-pressed={activeTab === t.key}
            onClick={() => setActiveTab(t.key)}
            className={`-mb-px border-b-2 py-2.5 font-serif text-lg transition-colors ${
              activeTab === t.key
                ? "border-ink font-semibold text-ink"
                : "border-transparent text-muted hover:text-ink"
            }`}
          >
            {t.label}
          </button>
        ))}
      </nav>

      {/* Tab content */}
      <div className="mt-8">
        {activeTab === "overview" && <OverviewTab profile={p} isAdmin={isAdmin} />}
        {activeTab === "scouting" && <ScoutingTab profile={p} isAdmin={isAdmin} />}
      </div>
    </div>
  );
}

// ─── Overview Tab ────────────────────────────────────────────────────────────

function OverviewTab({ profile: p, isAdmin = false }: { profile: PlayerProfile; isAdmin?: boolean }) {
  // Newest season key in the alignment data ("2025", "2026", ...); the rest is "career".
  const alignSeason = [...new Set(Object.values(p.alignments).flatMap((d) => Object.keys(d ?? {})))]
    .filter((k) => /^\d{4}$/.test(k)).sort().pop() ?? "2025";
  // Written sections still at "TBD" are left out for visitors; the admin sees them.
  const written = (v: string | null | undefined) => (isAdmin ? !!v : !isPlaceholder(v));

  return (
    <div className="space-y-12">
      {/* Player Summary */}
      {written(p.player_summary) && (
        <section>
          <h2 className={sectionHeading}>Player Summary</h2>
          <p className={`mt-4 ${readingText}`}>{p.player_summary}</p>
        </section>
      )}

      {/* Strengths / Weaknesses / Accolades */}
      {(written(p.strengths) || written(p.weaknesses) || written(p.accolades)) && (
        <div className="grid grid-cols-1 gap-x-10 gap-y-10 lg:grid-cols-3">
          {written(p.strengths) && (
            <section>
              <h2 className={`${headingRule} text-grade-great`}>Strengths</h2>
              <p className={`mt-4 ${readingText}`}>{p.strengths}</p>
            </section>
          )}
          {written(p.weaknesses) && (
            <section>
              <h2 className={`${headingRule} text-grade-poor`}>Weaknesses</h2>
              <p className={`mt-4 ${readingText}`}>{p.weaknesses}</p>
            </section>
          )}
          {written(p.accolades) && (
            <section>
              <h2 className={sectionHeading}>Accolades</h2>
              <p className={`mt-4 ${readingText}`}>{p.accolades}</p>
            </section>
          )}
        </div>
      )}

      {/* PFF / Athletic / Rankings / ADP / Site Ratings / NFL / DraftBuzz / Injuries / Alignments,
          flowed into newspaper-style columns */}
      <div className="columns-1 gap-x-10 sm:columns-2 lg:columns-3 xl:columns-4">
        <Section title="PFF Scores">
          <dl>
            {Object.entries(p.pff_scores).filter(([, v]) => {
              if (!v || v === "TBD") return false;
              if (typeof v === "object" && v !== null && "value" in v) return v.value != null && v.value !== "TBD";
              return true;
            }).sort(([a], [b]) => {
              // Season grades ("2026 Grade", "25 Grade", ...) come first, newest first
              const year = (k: string) => {
                const m = k.match(/^(\d{2}|\d{4}) Grade$/);
                return m ? (m[1].length === 2 ? 2000 + Number(m[1]) : Number(m[1])) : null;
              };
              const ay = year(a), by = year(b);
              if (ay !== null && by !== null) return by - ay;
              if (ay !== null) return -1;
              if (by !== null) return 1;
              return 0;
            }).map(([metric, raw]) => {
              const isObj = typeof raw === "object" && raw !== null && "value" in raw;
              const displayVal = isObj ? (raw as { value: unknown }).value : raw;
              const percentile = isObj ? (raw as { percentile?: number }).percentile : undefined;

              // Color using direction-aware percentile
              // (inverted stats and neutral stats handled automatically)
              let color = PLAIN;
              const num = typeof displayVal === "number" ? displayVal : parseFloat(String(displayVal));
              if (percentile != null && !isNaN(percentile)) {
                color = getPffColorForProfile(metric, percentile);
              } else if (!isNaN(num)) {
                color = getPffColorByValue(metric, num);
              }

              return (
                <Row
                  key={metric}
                  label={metric}
                  value={typeof displayVal === "number" ? (Number.isInteger(displayVal) ? displayVal : displayVal.toFixed(1)) : String(displayVal)}
                  valueClass={`font-semibold ${color}`}
                />
              );
            })}
          </dl>
          {Object.keys(p.pff_scores).length === 0 && (
            <p className={emptyText}>No PFF scores yet.</p>
          )}
        </Section>

        <Section title="Athletic Testing">
          {(() => {
            const entries = Object.entries(p.athletic_scores).filter(([k]) => !["Result", "Grade", "Gridiron"].includes(k));
            if (entries.length === 0) return <p className={emptyText}>No athletic data yet.</p>;

            // Separate composites / standalone from metrics with scores
            const composites = ["RAS", "Size", "Speed", "Explosive", "Agility"];
            const standalone = ["Hand Size", "Arm Length"];
            const ras = entries.find(([k]) => k === "RAS");
            const compositeEntries = entries.filter(([k]) => composites.includes(k) && k !== "RAS");
            const standaloneEntries = entries.filter(([k]) => standalone.includes(k));
            const metricEntries = entries.filter(([k]) => !composites.includes(k) && !standalone.includes(k));

            return (
              <div>
                {/* RAS overall */}
                {ras && (
                  <dl>
                    <div className="flex items-baseline justify-between gap-4 border-b border-rule py-2">
                      <dt className="label-caps text-[13px] text-ink">RAS</dt>
                      <dd className="font-serif text-2xl font-semibold leading-none tabular-nums text-ink">{ras[1].result || <Dash />}</dd>
                    </div>
                  </dl>
                )}

                {/* Measurements */}
                {standaloneEntries.length > 0 && (
                  <dl>
                    {standaloneEntries.map(([metric, data]) => (
                      <Row key={metric} label={metric} value={data.result || <Dash />} valueClass="font-semibold" />
                    ))}
                  </dl>
                )}

                {/* Metric rows: label | result | score */}
                {metricEntries.length > 0 && (
                  <table className="mt-2 w-full border-collapse text-base tabular-nums">
                    <caption className="sr-only">Athletic testing results and scores</caption>
                    <thead>
                      <tr className="border-b border-rule">
                        <th scope="col" className={miniTh}>Metric</th>
                        <th scope="col" className={`${miniTh} w-16 text-right`}>Result</th>
                        <th scope="col" className={`${miniTh} w-12 pl-3 text-right`}>Score</th>
                      </tr>
                    </thead>
                    <tbody>
                      {metricEntries.map(([metric, data]) => (
                        <tr key={metric} className="border-b border-rule">
                          <th scope="row" className="py-1.5 pr-3 text-left font-normal text-muted">{metric}</th>
                          <td className="py-1.5 text-right font-semibold text-ink">{data.result || <Dash />}</td>
                          <td className={`py-1.5 pl-3 text-right font-semibold ${data.grade ? (parseFloat(data.grade) >= 8 ? "text-grade-great" : parseFloat(data.grade) >= 5 ? "text-grade-good" : "text-grade-poor") : "text-muted"}`}>{data.grade || "—"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}

                {/* Composite grades */}
                {compositeEntries.length > 0 && (
                  <dl className="mt-2 grid grid-cols-2 gap-x-4">
                    {compositeEntries.map(([metric, data]) => {
                      const val = (data.result || "").toUpperCase();
                      const color = val === "ELITE" ? "text-grade-elite"
                        : val === "GREAT" ? "text-grade-great"
                        : val === "GOOD" ? "text-grade-good"
                        : val === "OKAY" ? "text-grade-below"
                        : val === "POOR" ? "text-grade-poor"
                        : val === "VERY POOR" ? "text-grade-poor"
                        : "text-muted";
                      return (
                        <div key={metric} className="flex flex-wrap items-baseline justify-between gap-x-2 border-b border-rule py-1.5">
                          <dt className="text-[15px] text-muted">{metric}</dt>
                          <dd className={`label-caps text-xs ${color}`}>{data.result || "—"}</dd>
                        </div>
                      );
                    })}
                  </dl>
                )}
              </div>
            );
          })()}
        </Section>

        {/* Overall Rankings */}
        <Section title="Overall Rankings">
          <dl>
            {[...p.rankings].sort((a, b) => a.source.localeCompare(b.source)).map((r, i) => (
              <Row
                key={i}
                label={r.source}
                value={r.overall_rank != null ? `#${Math.round(r.overall_rank)}` : "—"}
                valueClass={`font-semibold ${r.overall_rank && r.overall_rank <= 10 ? "text-grade-great" : r.overall_rank && r.overall_rank <= 32 ? "text-grade-good" : "text-ink"}`}
              />
            ))}
          </dl>
        </Section>

        {/* Positional Rankings */}
        <Section title="POS Rankings">
          <dl>
            {[...p.rankings].sort((a, b) => a.source.localeCompare(b.source)).map((r, i) => (
              <Row
                key={i}
                label={r.source}
                value={r.positional_rank && r.positional_rank !== "Unranked" ? `#${r.positional_rank}` : "—"}
                valueClass="font-semibold text-ink"
              />
            ))}
          </dl>
        </Section>

        {/* ADP by Source */}
        <Section title="ADP">
          <dl>
            {Object.entries(p.adp_by_source)
              .filter(([, v]) => v != null)
              .sort((a, b) => a[0].localeCompare(b[0]))
              .map(([source, adp]) => (
                <Row
                  key={source}
                  label={source}
                  value={`#${adp}`}
                  valueClass={`font-semibold ${adp && adp <= 10 ? "text-grade-great" : adp && adp <= 32 ? "text-grade-good" : "text-ink"}`}
                />
              ))}
          </dl>
          {Object.keys(p.adp_by_source).filter(k => p.adp_by_source[k] != null).length === 0 && (
            <p className={emptyText}>No ADP data yet.</p>
          )}
        </Section>

        <Section title="Site Ratings">
          <dl>
            {Object.entries(p.site_ratings).filter(([, v]) => v).sort((a, b) => a[0].localeCompare(b[0])).map(([source, grade]) => {
              const num = parseGradeValue(grade);
              const color = num != null ? getGradeColor(source, num) : PLAIN;
              return <Row key={source} label={source} value={grade} valueClass={`font-semibold ${color}`} />;
            })}
          </dl>
          {Object.keys(p.site_ratings).filter(k => p.site_ratings[k]).length === 0 && (
            <p className={emptyText}>No ratings yet.</p>
          )}
        </Section>

        {p.nfl_profile && (p.nfl_profile.production_score || p.nfl_profile.athleticism_score || p.nfl_profile.total_score || p.nfl_profile.prospect_grade) && (
          <Section title="NFL Score Breakdown">
            <dl>
              {p.nfl_profile.prospect_grade && (() => {
                const num = parseGradeValue(String(p.nfl_profile!.prospect_grade));
                const color = num != null ? getGradeColor("NFL.com", num) : PLAIN;
                return (
                  <Row
                    label="Prospect Grade"
                    value={String(p.nfl_profile!.prospect_grade)}
                    valueClass={`text-lg font-bold ${color}`}
                    note={p.nfl_profile!.prospect_grade_indicator ? String(p.nfl_profile!.prospect_grade_indicator) : undefined}
                  />
                );
              })()}
              {(["Production", "Athleticism", "Total"] as const).map((label) => {
                const scoreKey = `${label.toLowerCase()}_score`;
                const rankKey = `${label.toLowerCase()}_score_rank`;
                const score = p.nfl_profile?.[scoreKey];
                const rank = p.nfl_profile?.[rankKey];
                if (!score) return null;
                const num = typeof score === "number" ? score : parseFloat(String(score));
                const color = !isNaN(num) ? (num >= 90 ? "text-grade-elite" : num >= 75 ? "text-grade-great" : num >= 60 ? "text-grade-good" : "text-grade-below") : "text-ink";
                return (
                  <Row
                    key={label}
                    label={label}
                    value={score}
                    valueClass={`text-lg font-bold ${color}`}
                    note={rank ? String(rank) : undefined}
                  />
                );
              })}
            </dl>
          </Section>
        )}

        {Object.keys(p.draftbuzz_grades).length > 0 && (
          <Section title="DraftBuzz Grades">
            <dl>
              {Object.entries(p.draftbuzz_grades).filter(([, v]) => v != null).map(([cat, grade]) => {
                const color = grade != null ? getDraftBuzzGradeColor(grade) : PLAIN;
                return <Row key={cat} label={cat} value={grade?.toFixed(2)} valueClass={`font-semibold ${color}`} />;
              })}
            </dl>
          </Section>
        )}

        {p.injury_history.length > 0 && (
          <Section title="Injury History">
            <ul>
              {p.injury_history.map((inj, i) => (
                <li key={i} className="border-b border-rule py-2">
                  <p className="text-base leading-snug text-ink">{inj.detail}</p>
                  {(inj.recovery_time || inj.year) && (
                    <p className="mt-0.5 flex flex-wrap gap-x-3 text-sm text-muted">
                      {inj.recovery_time && <span>Recovery: {inj.recovery_time}</span>}
                      {inj.year && <span>Year: {inj.year}</span>}
                    </p>
                  )}
                </li>
              ))}
            </ul>
          </Section>
        )}

        {Object.keys(p.alignments).length > 0 && (
          // The season column is whichever year the data carries: "2025" from the
          // spreadsheet import, "2026" from the PFF sync for the 2027 class.
          <Section title="Snap Alignments">
            <table className="w-full border-collapse text-base tabular-nums">
              <caption className="sr-only">Snaps by alignment, {alignSeason} season and career</caption>
              <thead>
                <tr className="border-b border-rule">
                  <th scope="col" className={miniTh}>Alignment</th>
                  <th scope="col" className={`${miniTh} w-14 text-right`}>{alignSeason}</th>
                  <th scope="col" className={`${miniTh} w-16 text-right`}>Career</th>
                </tr>
              </thead>
              <tbody>
                {Object.entries(p.alignments).sort((a, b) => {
                  const olOrder = ["LT", "LG", "C", "RG", "RT"];
                  const ai = olOrder.indexOf(a[0]), bi = olOrder.indexOf(b[0]);
                  if (ai !== -1 && bi !== -1) return ai - bi;
                  if (ai !== -1) return -1;
                  if (bi !== -1) return 1;
                  return a[0].localeCompare(b[0]);
                }).map(([align, data]) => (
                  <tr key={align} className="border-b border-rule">
                    <th scope="row" className="py-1.5 pr-3 text-left font-normal text-muted">{align}</th>
                    <td className="py-1.5 text-right text-ink">{data[alignSeason] ?? <Dash />}</td>
                    <td className="py-1.5 text-right text-muted">{data.career ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Section>
        )}
      </div>

      {/* Media Links */}
      {p.media_links.length > 0 && (
        <section>
          <h2 className={sectionHeading}>Highlights &amp; Media</h2>
          <ul className="mt-1">
            {p.media_links
              .filter((m) => m.url)
              .map((m, i) => (
                <li key={i} className="flex flex-wrap items-baseline gap-x-3 border-b border-rule py-2.5">
                  <a
                    href={m.url || "#"}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-serif text-[17px] text-ink underline decoration-rule underline-offset-2 transition-colors hover:text-accent hover:decoration-accent"
                  >
                    {m.description}
                    <span aria-hidden="true" className="ml-1 inline-block no-underline">&#8599;</span>
                    <span className="sr-only"> (opens in a new tab)</span>
                  </a>
                  {m.source && <span className="label-caps text-[11px] text-muted">{m.source}</span>}
                </li>
              ))}
          </ul>
        </section>
      )}

    </div>
  );
}

// ─── Scouting Tab ────────────────────────────────────────────────────────────

function ScoutingTab({ profile: p, isAdmin = false }: { profile: PlayerProfile; isAdmin?: boolean }) {
  const router = useRouter();
  const [expanded, setExpanded] = useState<string | null>(null);
  const [analyzing, setAnalyzing] = useState<string | null>(null);
  const [statusMap, setStatusMap] = useState<Record<string, "success" | "error">>({});
  const analyzedList = p.analyzed_sources ?? [];
  const analyzedSources = new Set<string>(analyzedList);

  const sourcesWithContent = p.commentary.filter(
    (c) => c.sections.length > 0 && c.sections.some((s) => s.text && s.text.trim().length > 0)
  );

  // Runs one analysis; key is the source name, or episodeKey() for a podcast episode.
  async function runAnalysis(key: string, analyze: () => ReturnType<typeof analyzeCommentary>) {
    setAnalyzing(key);
    const result = await analyze();
    setAnalyzing(null);
    if ("error" in result) {
      setStatusMap((prev) => ({ ...prev, [key]: "error" }));
      alert(`Analysis failed: ${result.error}`);
    } else {
      setStatusMap((prev) => ({ ...prev, [key]: "success" }));
      router.refresh();
    }
  }

  const episodeDone = (source: string, title: string) =>
    isEpisodeAnalyzed(analyzedList, source, title) || statusMap[episodeKey(source, title)] === "success";

  const analyzeButton =
    "label-caps whitespace-nowrap border border-ink px-2.5 py-1 text-[11px] text-ink transition-colors hover:bg-paper-deep disabled:cursor-not-allowed disabled:opacity-40";

  return (
    <div className="space-y-12">

      {/* Skills & Traits */}
      {Object.keys(p.skills_traits).length > 0 && (
        <section>
          <h2 className={serifHeading}>Skills &amp; Traits Breakdown</h2>
          <div className="mt-6 grid grid-cols-1 gap-x-12 gap-y-8 md:grid-cols-2">
            {Object.entries(p.skills_traits).map(([category, data]) => (
              <div key={category} className="border-t border-rule pt-4">
                <h3 className="font-serif text-xl font-semibold text-ink">{category}</h3>
                {data.positives && (
                  <div className="mt-3">
                    <p className="label-caps text-[11px] text-grade-great">Positives</p>
                    <p className={`mt-1 ${readingText}`}>{data.positives}</p>
                  </div>
                )}
                {data.negatives && (
                  <div className="mt-3">
                    <p className="label-caps text-[11px] text-grade-poor">Negatives</p>
                    <p className={`mt-1 ${readingText}`}>{data.negatives}</p>
                  </div>
                )}
                {!data.positives && !data.negatives && (
                  <p className={`mt-2 ${emptyText}`}>No data yet.</p>
                )}
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Commentary */}
      {sourcesWithContent.length > 0 && (
        <section>
          <h2 className={serifHeading}>Commentary</h2>
          <div className="mt-2">
            {sourcesWithContent.map((source, idx) => {
              const isOpen = expanded === source.source;
              const panelId = `commentary-panel-${idx}`;
              const podcast = isPodcastSource(source.source);
              // Podcast episodes are analyzed one at a time; skip any without text.
              const episodes = podcast
                ? source.sections.filter((s): s is { title: string; text: string } => !!s.title && !!s.text?.trim())
                : [];
              const episodesDone = episodes.filter((s) => episodeDone(source.source, s.title)).length;
              return (
                <div key={source.source} className="border-b border-rule">
                  <div className="flex items-center justify-between gap-3 py-4">
                    <h3 className="min-w-0 flex-1">
                      <button
                        type="button"
                        onClick={() => setExpanded(isOpen ? null : source.source)}
                        aria-expanded={isOpen}
                        aria-controls={panelId}
                        className="group block w-full text-left"
                      >
                        <span className="block font-serif text-xl font-semibold text-ink transition-colors group-hover:text-accent">
                          {source.source}
                        </span>
                        <span className="mt-0.5 block font-serif text-[15px] italic text-muted">
                          {podcast
                            ? `${source.sections.length} episode${source.sections.length !== 1 ? "s" : ""}`
                            : `${source.sections.length} section${source.sections.length !== 1 ? "s" : ""}`}
                        </span>
                      </button>
                    </h3>
                    <div className="flex items-center gap-3">
                      {isAdmin && podcast && episodes.length > 0 && (
                        episodesDone === episodes.length ? (
                          <span className="label-caps whitespace-nowrap text-[11px] text-grade-great">&#10003; All analyzed</span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setExpanded(source.source)}
                            className="label-caps whitespace-nowrap text-[11px] text-muted underline decoration-rule underline-offset-4 transition-colors hover:text-ink"
                          >
                            {episodesDone} of {episodes.length} analyzed
                          </button>
                        )
                      )}
                      {isAdmin && !podcast && (
                        analyzedSources.has(source.source) || statusMap[source.source] === "success" ? (
                          <span className="label-caps whitespace-nowrap text-[11px] text-grade-great">&#10003; Analyzed</span>
                        ) : (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              runAnalysis(source.source, () => analyzeCommentary(p.slug, source.source, source.sections));
                            }}
                            disabled={analyzing !== null}
                            className={analyzeButton}
                          >
                            {analyzing === source.source ? "Analyzing..." : "Analyze"}
                          </button>
                        )
                      )}
                      <button
                        type="button"
                        onClick={() => setExpanded(isOpen ? null : source.source)}
                        aria-expanded={isOpen}
                        aria-controls={panelId}
                        className="p-1 text-muted transition-colors hover:text-ink"
                      >
                        <span className="sr-only">{isOpen ? `Hide ${source.source}` : `Show ${source.source}`}</span>
                        <svg
                          className={`h-5 w-5 transition-transform ${isOpen ? "rotate-180" : ""}`}
                          fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true"
                        >
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.75} d="M19 9l-7 7-7-7" />
                        </svg>
                      </button>
                    </div>
                  </div>

                  {isOpen && (
                    <div id={panelId} className="space-y-6 pb-8 pt-1">
                      {source.sections.map((section, i) => {
                        const title = section.title;
                        const canAnalyzeEpisode = isAdmin && podcast && !!title && !!section.text?.trim();
                        const key = title ? episodeKey(source.source, title) : "";
                        return (
                          <div key={i}>
                            {(title || canAnalyzeEpisode) && (
                              <div className="mb-2 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                                {title && (
                                  <h4 className="label-caps text-[13px] text-ink">
                                    {title}
                                  </h4>
                                )}
                                {canAnalyzeEpisode && (
                                  episodeDone(source.source, title) ? (
                                    <span className="label-caps whitespace-nowrap text-[11px] text-grade-great">&#10003; Analyzed</span>
                                  ) : (
                                    <button
                                      type="button"
                                      onClick={() => runAnalysis(key, () => analyzeEpisode(p.slug, source.source, title))}
                                      disabled={analyzing !== null}
                                      className={analyzeButton}
                                    >
                                      {analyzing === key ? "Analyzing..." : "Analyze episode"}
                                    </button>
                                  )
                                )}
                              </div>
                            )}
                            <p className={readingText}>
                              {section.text}
                            </p>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}
