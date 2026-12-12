"use client";

import { useState, useCallback, useRef } from "react";
import Papa from "papaparse";
import * as XLSX from "xlsx";
import { importData, deleteSourceData, getExistingSources } from "./actions";
import type { DataType, ColumnMapping, UploadResult } from "./actions";
import { RANKING_SOURCES, BIO_SOURCES } from "@/lib/types";

// ─── Data Type Config ───────────────────────────────────────────────────────

interface DataTypeConfig {
  label: string;
  description: string;
  requiredColumns: { key: string; label: string; required: boolean }[];
  needsSource: boolean;
  /** When set, source name must be chosen from this list (renders a dropdown). */
  allowedSources?: readonly string[];
}

const DATA_TYPES_UNSORTED: Record<DataType, DataTypeConfig> = {
  rankings: {
    label: "Rankings",
    description: "Per-source overall and positional rankings. Source must be one of the 14 canonical ranking sources. Map 'Rank' for overall, 'Position Rank' for positional — both write to all three ranking tables. Either or both can be omitted. Optionally include bio data (height, weight, age, year).",
    requiredColumns: [
      { key: "player_name", label: "Player Name", required: true },
      { key: "rank", label: "Overall Rank", required: false },
      { key: "position_rank", label: "Position Rank", required: false },
      { key: "position", label: "Position", required: false },
      { key: "college", label: "College", required: false },
      { key: "height", label: "Height", required: false },
      { key: "weight", label: "Weight", required: false },
      { key: "age", label: "Age", required: false },
      { key: "year", label: "Year / Eligibility", required: false },
    ],
    needsSource: true,
    allowedSources: RANKING_SOURCES,
  },
  mocks: {
    label: "Mock Drafts",
    description: "Full mock draft (replaces existing mock for this source)",
    requiredColumns: [
      { key: "pick_number", label: "Pick Number", required: true },
      { key: "team", label: "Team", required: true },
      { key: "player_name", label: "Player Name", required: true },
      { key: "position", label: "Position", required: false },
      { key: "college", label: "College", required: false },
    ],
    needsSource: true,
  },
  source_dates: {
    label: "Source Dates",
    description: "When ranking/mock sources were last updated",
    requiredColumns: [
      { key: "source", label: "Source Name", required: true },
      { key: "source_type", label: "Type (ranking/mock)", required: true },
      { key: "date", label: "Date", required: true },
    ],
    needsSource: false,
  },
  pff_scores: {
    label: "PFF Scores + Alignments",
    description: "PFF_Stats sheet — auto-detects position, computes percentiles, imports alignments & overview. Column B must be position.",
    requiredColumns: [
      { key: "player_name", label: "Player Name", required: true },
      { key: "position", label: "Position (Column B)", required: true },
    ],
    needsSource: false,
  },
  draftbuzz_grades: {
    label: "DraftBuzz Grades",
    description: "DraftBuzz position sheet (DB CB, DB DL, etc.). Set Source to the position group (e.g. CB, DL, LB, OL, QB, RB, SAF, TE, WR).",
    requiredColumns: [
      { key: "player_name", label: "Player Name", required: true },
    ],
    needsSource: true,
  },
  athletic_scores: {
    label: "Athletic Scores (RAS Data)",
    description: "RAS / Combine data — height, weight, speed, agility, explosiveness scores",
    requiredColumns: [
      { key: "player_name", label: "Player Name", required: true },
      { key: "position", label: "Position", required: false },
    ],
    needsSource: false,
  },
  site_ratings: {
    label: "Site Ratings (Grades)",
    description: "Grades sheet — NFL.com, ESPN, Gridiron, Bleacher ratings per player",
    requiredColumns: [
      { key: "player_name", label: "Player Name", required: true },
      { key: "position", label: "Position", required: false },
      { key: "college", label: "College/School", required: false },
    ],
    needsSource: false,
  },
  nfl_profiles: {
    label: "NFL.com Profiles",
    description: "NFL.com prospect profiles — imports rankings, grades, scouting reports, comps, and eligibility in one shot",
    requiredColumns: [
      { key: "player_name", label: "Player Name", required: true },
      { key: "position", label: "Position", required: false },
      { key: "school", label: "School", required: false },
      { key: "rank", label: "Rank", required: false },
      { key: "pos_rank", label: "Pos Rank", required: false },
      { key: "prospect_grade", label: "Prospect Grade", required: false },
      { key: "prospect_grade_indicator", label: "Grade Indicator", required: false },
      { key: "overview", label: "Overview", required: false },
      { key: "strengths", label: "Strengths", required: false },
      { key: "weaknesses", label: "Weaknesses", required: false },
      { key: "sources_tell_us", label: "Sources Tell Us", required: false },
      { key: "nfl_comparison", label: "NFL Comparison", required: false },
      { key: "eligibility", label: "Eligibility", required: false },
      { key: "production_score", label: "Production Score", required: false },
      { key: "production_score_rank", label: "Production Score Rank", required: false },
      { key: "athleticism_score", label: "Athleticism Score", required: false },
      { key: "athleticism_score_rank", label: "Athleticism Score Rank", required: false },
      { key: "total_score", label: "Total Score", required: false },
      { key: "total_score_rank", label: "Total Score Rank", required: false },
    ],
    needsSource: false,
  },
  bleacher_profiles: {
    label: "Bleacher Report Profiles",
    description: "Bleacher Report prospect profiles — rankings, grades, round projections, pro comps, and scouting commentary",
    requiredColumns: [
      { key: "player_name", label: "Player Name", required: true },
      { key: "overall_rank", label: "Overall Rank", required: false },
      { key: "grade", label: "Grade", required: false },
      { key: "pro_comparison", label: "Pro Comparison", required: false },
      { key: "projected_round", label: "Projected Round", required: false },
      { key: "overall", label: "Overall (Overview text)", required: false },
      { key: "positives", label: "Positives", required: false },
      { key: "negatives", label: "Negatives", required: false },
    ],
    needsSource: false,
  },
  espn_profiles: {
    label: "ESPN Profiles",
    description: "ESPN prospect profiles — overall rank, position rank, grade, and scouting analysis in one shot",
    requiredColumns: [
      { key: "player_name", label: "Player Name", required: true },
      { key: "rank", label: "Rank", required: false },
      { key: "pos_rank", label: "Pos Rank", required: false },
      { key: "grade", label: "Grade", required: false },
      { key: "position", label: "Position", required: false },
      { key: "school", label: "School", required: false },
      { key: "analysis", label: "Analysis", required: false },
    ],
    needsSource: false,
  },
  bio_data: {
    label: "Bio Data",
    description: "Import player bio info — height, weight, age, DOB, class/eligibility, games, snaps, position, college, projected round. Source must be one of the approved bio sources. Set Bio Priority to control which source wins when data conflicts.",
    requiredColumns: [
      { key: "player_name",     label: "Player Name",      required: true  },
      { key: "height",          label: "Height",           required: false },
      { key: "weight",          label: "Weight",           required: false },
      { key: "age",             label: "Age",              required: false },
      { key: "dob",             label: "Date of Birth",    required: false },
      { key: "year",            label: "Year / Eligibility", required: false },
      { key: "games",           label: "Career Games",     required: false },
      { key: "snaps",           label: "Career Snaps",     required: false },
      { key: "position",        label: "Position",         required: false },
      { key: "college",         label: "College",          required: false },
      { key: "projected_round", label: "Projected Round",  required: false },
    ],
    needsSource: true,
    allowedSources: BIO_SOURCES,
  },
  pff_big_board: {
    label: "PFF Big Board",
    description: "PFF Big Board scrape — ranking (source: PFF Big Board), bio (H/W/Age/Class via pff priority 4), and scouting content (Bottom Line, Summary, Pros, Cons, Player Comp — source: PFF)",
    requiredColumns: [
      { key: "player_name",  label: "Player Name",  required: true },
      { key: "rank",         label: "PFF Big Board Rank", required: false },
      { key: "position",     label: "Position",     required: false },
      { key: "college",      label: "College / School", required: false },
      { key: "height",       label: "Height",       required: false },
      { key: "weight",       label: "Weight",       required: false },
      { key: "year",         label: "Year / Class", required: false },
      { key: "age",          label: "Age",          required: false },
      { key: "bottom_line",  label: "Bottom Line",  required: false },
      { key: "summary",      label: "Summary",      required: false },
      { key: "pros",         label: "Pros",         required: false },
      { key: "cons",         label: "Cons",         required: false },
      { key: "player_comp",  label: "Player Comp",  required: false },
    ],
    needsSource: false,
  },
  pff_preseason: {
    label: "PFF Preseason Commentary",
    description: "PFF Preseason scouting commentary — one commentary blob per player, written as source \"PFF Preseason\" on the player profile Scouting tab.",
    requiredColumns: [
      { key: "player_name", label: "Player Name", required: true },
      { key: "position",    label: "Position",    required: false },
      { key: "college",     label: "College / School", required: false },
      { key: "commentary",  label: "Commentary",  required: true },
    ],
    needsSource: false,
  },
  miller_profiles: {
    label: "Matt Miller Profiles",
    description: "Matt Miller scouting commentary — one commentary blob per player, written as source \"Matt Miller\" on the player profile Scouting tab.",
    requiredColumns: [
      { key: "player_name", label: "Player Name", required: true },
      { key: "position",    label: "Position",    required: false },
      { key: "college",     label: "College / School", required: false },
      { key: "commentary",  label: "Commentary",  required: true },
    ],
    needsSource: false,
  },
};

// Sort upload options alphabetically by label
const DATA_TYPES = DATA_TYPES_UNSORTED;
const DATA_TYPE_ENTRIES = (Object.entries(DATA_TYPES) as [DataType, DataTypeConfig][])
  .sort((a, b) => a[1].label.localeCompare(b[1].label));

// ─── Step Enum ──────────────────────────────────────────────────────────────

type Step = "select-type" | "upload-file" | "map-columns" | "preview" | "importing" | "done";

// ─── Component ──────────────────────────────────────────────────────────────

export function UploadManager() {
  const [step, setStep] = useState<Step>("select-type");
  const [draftYear, setDraftYear] = useState<number>(2027);
  const [dataType, setDataType] = useState<DataType>("rankings");
  const [sourceName, setSourceName] = useState("");
  const [existingSources, setExistingSources] = useState<string[]>([]);
  const [fileName, setFileName] = useState("");
  const [csvHeaders, setCsvHeaders] = useState<string[]>([]);
  const [csvRows, setCsvRows] = useState<Record<string, string>[]>([]);
  const [mapping, setMapping] = useState<ColumnMapping>({});
  const [result, setResult] = useState<UploadResult | null>(null);
  const [error, setError] = useState("");
  const [importing, setImporting] = useState(false);
  const [deleteConfirm, setDeleteConfirm] = useState<string | null>(null);
  const [deleteResult, setDeleteResult] = useState<string | null>(null);
  const [bioPriority, setBioPriority] = useState<number | undefined>(undefined);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const config = DATA_TYPES[dataType];

  // Load existing sources when data type changes
  const loadSources = useCallback(async (dt: DataType) => {
    try {
      const sources = await getExistingSources(dt, draftYear);
      setExistingSources(sources);
    } catch { setExistingSources([]); }
  }, [draftYear]);

  // ─── Step 1: Select data type ───────────────────────────────────────────

  const handleTypeSelect = async (dt: DataType) => {
    setDataType(dt);
    setStep("upload-file");
    setSourceName("");
    setCsvHeaders([]);
    setCsvRows([]);
    setMapping({});
    setResult(null);
    setError("");
    setBioPriority(undefined);
    await loadSources(dt);
  };

  // ─── Step 2: Parse file ─────────────────────────────────────────────────

  const parseFile = useCallback((file: File) => {
    setFileName(file.name);
    setError("");

    // Reject files larger than 10 MB to prevent browser freeze
    const MAX_FILE_SIZE = 10 * 1024 * 1024; // 10 MB
    if (file.size > MAX_FILE_SIZE) {
      setError(`File is too large (${(file.size / 1024 / 1024).toFixed(1)} MB). Maximum allowed size is 10 MB.`);
      return;
    }

    const ext = file.name.split(".").pop()?.toLowerCase();

    if (ext === "csv" || ext === "tsv" || ext === "txt") {
      Papa.parse(file, {
        header: true,
        skipEmptyLines: true,
        complete: (results) => {
          if (results.errors.length > 0) {
            setError(`Parse errors: ${results.errors.map((e) => e.message).join(", ")}`);
            return;
          }
          const headers = results.meta.fields || [];
          const rows = results.data as Record<string, string>[];
          setCsvHeaders(headers);
          setCsvRows(rows);
          autoMap(headers);
          setStep("map-columns");
        },
        error: (err) => setError(`Parse error: ${err.message}`),
      });
    } else if (ext === "xlsx" || ext === "xls") {
      const reader = new FileReader();
      reader.onload = (e) => {
        try {
          const wb = XLSX.read(e.target?.result, { type: "array", cellDates: true });
          const ws = wb.Sheets[wb.SheetNames[0]];
          const jsonData = XLSX.utils.sheet_to_json<Record<string, unknown>>(ws, { defval: "" });
          if (jsonData.length === 0) {
            setError("No data found in the Excel file.");
            return;
          }
          const headers = Object.keys(jsonData[0]);
          // Convert all values to strings; format JS Date objects as YYYY-MM-DD
          const rows = jsonData.map((row) => {
            const cleaned: Record<string, string> = {};
            for (const key of headers) {
              const v = row[key];
              if (v instanceof Date) {
                const y = v.getFullYear();
                const m = String(v.getMonth() + 1).padStart(2, "0");
                const d = String(v.getDate()).padStart(2, "0");
                cleaned[key] = `${y}-${m}-${d}`;
              } else {
                cleaned[key] = String(v ?? "");
              }
            }
            return cleaned;
          });
          setCsvHeaders(headers);
          setCsvRows(rows);
          autoMap(headers);
          setStep("map-columns");
        } catch (err) {
          setError(`Excel parse error: ${err instanceof Error ? err.message : String(err)}`);
        }
      };
      reader.readAsArrayBuffer(file);
    } else {
      setError("Unsupported file format. Please upload a .csv, .tsv, .xlsx, or .xls file.");
    }
  }, []);

  // Auto-map columns by fuzzy name matching
  const autoMap = (headers: string[]) => {
    const newMapping: ColumnMapping = {};
    const normalize = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

    for (const col of config.requiredColumns) {
      const colNorm = normalize(col.key);
      const labelNorm = normalize(col.label);

      // Try exact match first, then fuzzy
      const match = headers.find((h) => {
        const hNorm = normalize(h);
        return hNorm === colNorm
          || hNorm === labelNorm
          || hNorm.includes(colNorm)
          || colNorm.includes(hNorm)
          || hNorm.includes(labelNorm);
      });

      if (match) {
        newMapping[col.key] = match;
      }
    }

    setMapping(newMapping);
  };

  // ─── Step 3: Column Mapping ─────────────────────────────────────────────

  const handleMappingChange = (dbCol: string, csvCol: string) => {
    setMapping((prev) => ({ ...prev, [dbCol]: csvCol }));
  };

  const canProceed = () => {
    const requiredKeys = config.requiredColumns.filter((c) => c.required).map((c) => c.key);
    return requiredKeys.every((key) => mapping[key] && mapping[key] !== "");
  };

  // ─── Step 4: Preview + Import ───────────────────────────────────────────

  const handleImport = async () => {
    if (config.needsSource && !sourceName.trim()) {
      setError("Please enter a source name.");
      return;
    }

    setImporting(true);
    setError("");

    try {
      const res = await importData(dataType, csvRows, mapping, sourceName.trim(), bioPriority, draftYear);
      setResult(res);
      setStep("done");
    } catch (err) {
      setError(`Import failed: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setImporting(false);
    }
  };

  // ─── Delete source ─────────────────────────────────────────────────────

  const handleDeleteSource = async (src: string) => {
    try {
      const res = await deleteSourceData(dataType, src, draftYear);
      if (res.success) {
        setDeleteResult(`Deleted ${res.deleted} entries for "${src}" from the ${draftYear} class.`);
        setDeleteConfirm(null);
        await loadSources(dataType);
      } else {
        setDeleteResult(`Error: ${res.error}`);
      }
    } catch (err) {
      setDeleteResult(`Error: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  // ─── Reset ──────────────────────────────────────────────────────────────

  const reset = () => {
    setStep("select-type");
    setSourceName("");
    setCsvHeaders([]);
    setCsvRows([]);
    setMapping({});
    setResult(null);
    setError("");
    setFileName("");
    setDeleteConfirm(null);
    setDeleteResult(null);
    setBioPriority(undefined);
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  // ─── Render ─────────────────────────────────────────────────────────────

  const inputClass = "border border-rule bg-paper-light px-3 py-2 font-serif text-[15px] text-ink placeholder:text-faint focus:border-ink focus:outline-none";
  const labelClass = "label-caps mb-1.5 block text-[11px] text-muted";
  const helpClass = "mt-1.5 font-serif text-sm italic text-muted";
  const sectionHeading = "label-caps text-[13px] text-ink";
  const primaryButton = "label-caps bg-ink px-4 py-2.5 text-[13px] text-paper transition-colors hover:bg-accent disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-ink";
  const textButton = "label-caps text-[12px] text-muted transition-colors hover:text-ink disabled:cursor-not-allowed disabled:opacity-50";
  const previewTh = "label-caps whitespace-nowrap pb-2 pr-4 text-left text-[11px] font-semibold";

  return (
    <div className="space-y-6">
      {/* Step indicator */}
      <ol aria-label="Upload steps" className="flex flex-wrap items-center gap-x-2 gap-y-2">
        {(["select-type", "upload-file", "map-columns", "preview", "done"] as Step[]).map((s, i) => {
          const labels = ["Select Type", "Upload File", "Map Columns", "Preview & Import", "Done"];
          const stepOrder = ["select-type", "upload-file", "map-columns", "preview", "done"];
          const currentIdx = stepOrder.indexOf(step === "importing" ? "preview" : step);
          const isActive = i === currentIdx;
          const isDone = i < currentIdx;
          return (
            <li key={s} className="flex items-center gap-2">
              {i > 0 && <span aria-hidden="true" className="h-px w-6 bg-rule" />}
              <span
                aria-current={isActive ? "step" : undefined}
                className={`label-caps px-2 py-1 text-[11px] ${
                  isActive
                    ? "bg-ink text-paper"
                    : isDone
                      ? "text-grade-great"
                      : "text-muted"
                }`}
              >
                {isDone ? "✓" : i + 1}. {labels[i]}
              </span>
            </li>
          );
        })}
      </ol>

      {/* Error banner */}
      {error && (
        <div role="alert" className="border border-rule bg-paper-light px-4 py-3 font-serif text-[15px] text-ink">
          <span className="label-caps mr-2 text-[11px] text-accent">Error</span>
          {error}
        </div>
      )}

      {/* ──────── STEP 1: Select Data Type ──────── */}
      {step === "select-type" && (
        <div className="space-y-6">
          {/* Draft year toggle */}
          <div className="flex flex-wrap items-center gap-3">
            <span id="upload-draft-class" className="label-caps text-[11px] text-muted">Draft Class:</span>
            <div role="group" aria-labelledby="upload-draft-class" className="flex gap-0.5">
              {[2026, 2027].map((y) => (
                <button
                  key={y}
                  type="button"
                  aria-pressed={draftYear === y}
                  onClick={() => setDraftYear(y)}
                  className={`label-caps px-3 py-2 text-[13px] transition-colors ${
                    draftYear === y
                      ? "bg-ink text-paper"
                      : "text-muted hover:bg-paper-deep hover:text-ink"
                  }`}
                >
                  {y}
                </button>
              ))}
            </div>
          </div>
          <div className="grid grid-cols-1 gap-x-6 border-t border-ink sm:grid-cols-2 lg:grid-cols-3">
          {DATA_TYPE_ENTRIES.map(([key, cfg]) => (
            <button
              key={key}
              type="button"
              onClick={() => handleTypeSelect(key)}
              className="group border-b border-rule px-3 py-4 text-left transition-colors hover:bg-paper-deep focus-visible:outline focus-visible:outline-2 focus-visible:outline-ink"
            >
              <div className="font-serif text-lg font-semibold leading-snug text-ink transition-colors group-hover:text-accent">
                {cfg.label}
              </div>
              <div className="mt-1 font-serif text-sm leading-relaxed text-muted">{cfg.description}</div>
              <div className="mt-3 flex flex-wrap gap-1">
                {cfg.requiredColumns.filter((c) => c.required).map((c) => (
                  <span key={c.key} className="label-caps border border-rule px-1.5 py-0.5 text-[11px] text-muted">
                    {c.label}
                  </span>
                ))}
              </div>
            </button>
          ))}
          </div>
        </div>
      )}

      {/* ──────── STEP 2: Upload File ──────── */}
      {step === "upload-file" && (
        <div className="space-y-10">
          <section className="border-t border-ink pt-4">
            <h2 className={sectionHeading}>{config.label}</h2>
            <p className="mt-1 mb-5 max-w-3xl font-serif text-[15px] leading-relaxed text-muted">{config.description}</p>

            {/* Source name input — dropdown if allowedSources set, free text otherwise */}
            {config.needsSource && (
              <div className="mb-5">
                <label htmlFor="upload-source-name" className={labelClass}>
                  Source Name <span className="text-accent">*</span>
                </label>
                {config.allowedSources ? (
                  <>
                    <select
                      id="upload-source-name"
                      value={sourceName}
                      onChange={(e) => setSourceName(e.target.value)}
                      className={`${inputClass} w-full sm:w-80`}
                    >
                      <option value="">— Select source —</option>
                      {(dataType === "rankings" || dataType === "bio_data") ? (
                        <>
                          <optgroup label="Tier 1">
                            {(["PFF", "ESPN", "Brugler", "NFL.com"] as const).map((s) => (
                              <option key={s} value={s}>{s}</option>
                            ))}
                          </optgroup>
                          <optgroup label="Tier 2">
                            {(["Bleacher Report", "CBS", "Walter Football", "PFSN", "Matt Miller"] as const).map((s) => (
                              <option key={s} value={s}>{s}</option>
                            ))}
                          </optgroup>
                          <optgroup label="Tier 3">
                            {(["DraftBuzz", "Tankathon", "Kiper", "Yates", "DraftTek"] as const).map((s) => (
                              <option key={s} value={s}>{s}</option>
                            ))}
                          </optgroup>
                        </>
                      ) : (
                        config.allowedSources.map((s) => (
                          <option key={s} value={s}>{s}</option>
                        ))
                      )}
                    </select>
                    <p className={helpClass}>
                      {dataType === "rankings"
                        ? "Only the 14 canonical ranking sources are allowed. Tier 1 carries more weight in consensus."
                        : "Only the 14 canonical sources are allowed."}
                    </p>
                  </>
                ) : (
                  <>
                    <input
                      id="upload-source-name"
                      type="text"
                      value={sourceName}
                      onChange={(e) => setSourceName(e.target.value)}
                      placeholder="e.g. PFF, NFL.com, CBS, ESPN"
                      className={`${inputClass} w-full sm:w-80`}
                    />
                    <p className={helpClass}>
                      This identifies where the data came from. Use the same name for updates.
                    </p>
                  </>
                )}
              </div>
            )}

            {/* Bio Data Priority (rankings + bio_data) */}
            {(dataType === "rankings" || dataType === "bio_data") && (
              <div className="mb-5">
                <label htmlFor="upload-bio-priority" className={labelClass}>
                  Bio Data Priority <span className="font-serif font-normal normal-case italic tracking-normal">(optional)</span>
                </label>
                <p className="mb-2 max-w-3xl font-serif text-sm italic text-muted">
                  If this source includes height, weight, age, or year, set its priority for resolving conflicts.
                  Higher = more trusted. Existing defaults: DraftBuzz (1), NFL.com (2), Site Ratings (3), PFF (4).
                </p>
                <select
                  id="upload-bio-priority"
                  value={bioPriority ?? ""}
                  onChange={(e) => setBioPriority(e.target.value ? parseInt(e.target.value, 10) : undefined)}
                  className={`${inputClass} w-full sm:w-48`}
                >
                  <option value="">— No bio data —</option>
                  <option value="1">1 – Low</option>
                  <option value="2">2</option>
                  <option value="3">3 – Medium</option>
                  <option value="4">4</option>
                  <option value="5">5 – High</option>
                  <option value="6">6</option>
                  <option value="7">7 – Very High</option>
                  <option value="8">8</option>
                  <option value="9">9</option>
                  <option value="10">10 – Highest</option>
                </select>
              </div>
            )}

            {/* File upload */}
            <div
              className="relative cursor-pointer border border-dashed border-ink/40 bg-paper-light px-6 py-10 text-center font-serif text-muted transition-colors hover:border-ink"
              onClick={() => fileInputRef.current?.click()}
              onDragOver={(e) => { e.preventDefault(); e.stopPropagation(); }}
              onDrop={(e) => {
                e.preventDefault();
                e.stopPropagation();
                const file = e.dataTransfer.files[0];
                if (file) parseFile(file);
              }}
            >
              <input
                ref={fileInputRef}
                type="file"
                accept=".csv,.tsv,.txt,.xlsx,.xls"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) parseFile(file);
                }}
              />
              <div className="text-base">
                <span className="font-semibold text-ink underline decoration-rule underline-offset-2">Click to browse</span> or drag & drop
              </div>
              <div className="mt-1 text-sm italic">
                Supports .csv, .tsv, .xlsx, .xls
              </div>
            </div>

            {/* Required columns hint */}
            <div className="mt-5">
              <p className="label-caps mb-2 text-[11px] text-muted">Expected columns:</p>
              <div className="flex flex-wrap gap-1.5">
                {config.requiredColumns.map((c) => (
                  <span
                    key={c.key}
                    className={`label-caps border px-1.5 py-0.5 text-[11px] ${
                      c.required
                        ? "border-ink text-ink"
                        : "border-rule text-muted"
                    }`}
                  >
                    {c.label} {c.required && "*"}
                  </span>
                ))}
              </div>
            </div>
          </section>

          {/* Existing sources for this data type */}
          {existingSources.length > 0 && (
            <section className="border-t border-ink pt-4">
              <h3 className={`${sectionHeading} mb-3`}>Existing Sources</h3>
              {deleteResult && (
                <p
                  role="status"
                  className={`mb-3 border border-rule bg-paper-light px-4 py-3 font-serif text-[15px] ${
                    deleteResult.startsWith("Error") ? "text-accent" : "text-ink"
                  }`}
                >
                  {!deleteResult.startsWith("Error") && (
                    <span className="label-caps mr-2 text-[11px] text-grade-great">Done</span>
                  )}
                  {deleteResult}
                </p>
              )}
              <div className="flex flex-wrap gap-2">
                {existingSources.map((src) => (
                  <div key={src} className="flex items-center gap-1.5 border border-rule bg-paper-light px-3 py-1.5">
                    <span className="font-serif text-[15px] text-ink">{src}</span>
                    {deleteConfirm === src ? (
                      <div className="ml-1 flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => handleDeleteSource(src)}
                          className="label-caps text-[11px] text-accent hover:underline"
                        >
                          Confirm
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteConfirm(null)}
                          className="label-caps text-[11px] text-muted hover:text-ink"
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => { setDeleteConfirm(src); setDeleteResult(null); }}
                        className="ml-1 px-1 text-muted transition-colors hover:text-accent"
                        title={`Delete all ${config.label} from ${src}`}
                        aria-label={`Delete all ${config.label} from ${src}`}
                      >
                        ×
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </section>
          )}

          <button
            type="button"
            onClick={reset}
            className={textButton}
          >
            ← Back to type selection
          </button>
        </div>
      )}

      {/* ──────── STEP 3: Map Columns ──────── */}
      {step === "map-columns" && (
        <section className="border-t border-ink pt-4">
          <h2 className={sectionHeading}>Map Columns</h2>
          <p className="mt-1 mb-5 font-serif text-[15px] text-muted">
            File: <span className="font-semibold text-ink">{fileName}</span> — {csvRows.length} rows, {csvHeaders.length} columns
          </p>

          <div className="space-y-3">
            {config.requiredColumns.map((col) => (
              <div key={col.key} className="flex items-center gap-4">
                <label htmlFor={`upload-map-${col.key}`} className="label-caps w-32 shrink-0 text-[11px] text-muted sm:w-40">
                  {col.label}
                  {col.required && <span className="ml-1 text-accent">*</span>}
                </label>
                <select
                  id={`upload-map-${col.key}`}
                  value={mapping[col.key] || ""}
                  onChange={(e) => handleMappingChange(col.key, e.target.value)}
                  className={`${inputClass} min-w-0 max-w-xs flex-1`}
                >
                  <option value="">— Select column —</option>
                  {csvHeaders.map((h) => (
                    <option key={h} value={h}>{h}</option>
                  ))}
                </select>
                {mapping[col.key] && (
                  <span className="label-caps text-[13px] text-grade-great">✓</span>
                )}
              </div>
            ))}
          </div>

          <div className="mt-6 flex flex-wrap items-center gap-x-5 gap-y-3">
            <button
              type="button"
              onClick={() => setStep("preview")}
              disabled={!canProceed()}
              className={primaryButton}
            >
              Preview Import →
            </button>
            <button
              type="button"
              onClick={() => { setStep("upload-file"); setCsvHeaders([]); setCsvRows([]); setMapping({}); }}
              className={textButton}
            >
              ← Change file
            </button>
          </div>
        </section>
      )}

      {/* ──────── STEP 4: Preview ──────── */}
      {(step === "preview" || step === "importing") && (() => {
        // For PFF/DraftBuzz, show extra sample metric columns in preview
        const PFF_SAMPLE_COLS = ["25 Grade", "24 Grade", "23 Grade", "Coverage Grade", "Pass Rush Grade", "Passing Grade", "Receiving Grade", "Rushing Grade", "Run Block Grade", "Pass Block Grade", "Age", "Round Projection"];
        const extraPreviewCols = (dataType === "pff_scores")
          ? PFF_SAMPLE_COLS.filter((c) => csvHeaders.includes(c))
          : [];

        // Count how many known PFF metric columns are present
        const ALL_PFF_METRIC_COLS = [
          "25 Grade", "24 Grade", "23 Grade", "Coverage Grade", "Run Def Grade",
          "Completion % Allowed", "Forced Incom.", "Forced Incom. Rate", "Dropped Picks",
          "Coverage Stops", "Missed Tackles", "Missed Tackle Rate", "Passer Rating Against",
          "Interceptions", "Man Coverage", "Zone Coverage", "Tackling Grade", "Man %", "Zone %",
          "Pass Rush Grade", "True Pass Rush", "PR Win Rate", "Run Stop %", "Sacks", "Hits",
          "Hurries", "Batted Balls", "Forced Fumbles", "Tackling Grade2", "Missed Tackle Rate2",
          "Total Pressures", "Passing Grade", "Intermediate Passing Grade", "Deep Passing Grade",
          "No Pressure Grade", "Pressure Grade", "Adjusted Comp %", "Passing Average Depth of Target",
          "Big Time Throw", "TO Worthy Plays", "Receiving Grade", "Yards/ Routes Run", "Drop %",
          "CCR", "Grade vs Man", "YAC/Reception", "Rushing Grade", "Run Block Grade", "Pass Block Grade",
          "Age", "Summary", "Pros", "Cons", "Player Comp", "Bottom Line", "Round Projection",
        ];
        const ALL_PFF_ALIGN_COLS = [
          "Coverage D-Line Allignment", "Coverage Slot Allignment", "Coverage Corner Allignment",
          "Coverage Box Allignment", "Coverage Deep Allignment",
          "Dline A Gap Allignment", "Dline B Gap Allignment", "Dline Over Tackle Allignment",
          "Dline Outside Tackle Allignment", "Dline Off Ball Allignment",
          "LT Snaps", "LG Snaps", "C Snaps", "RG Snaps", "RT Snaps",
          "Slot Snaps", "Wide Snaps", "Inline Snaps",
        ];
        const matchedMetrics = (dataType === "pff_scores") ? ALL_PFF_METRIC_COLS.filter((c) => csvHeaders.includes(c)).length : 0;
        const matchedAligns = (dataType === "pff_scores") ? ALL_PFF_ALIGN_COLS.filter((c) => csvHeaders.includes(c)).length : 0;

        return (
        <section className="border-t border-ink pt-4">
          <h2 className={sectionHeading}>Preview Import</h2>
          <p className="mt-1 mb-5 font-serif text-[15px] text-muted">
            {config.label} — Source: <span className="font-semibold text-ink">{sourceName || "(none)"}</span> — {csvRows.length} rows
          </p>

          {/* PFF: Show detected column stats */}
          {dataType === "pff_scores" && (
            <div className="mb-5 border border-rule bg-paper-light p-4">
              <h3 className={`${sectionHeading} mb-2`}>Detected PFF Columns</h3>
              <div className="flex flex-wrap gap-x-6 gap-y-1 font-serif text-[15px] tabular-nums">
                <div>
                  <span className="text-muted">Total columns: </span>
                  <span className="font-semibold text-ink">{csvHeaders.length}</span>
                </div>
                <div>
                  <span className="text-muted">Metric columns matched: </span>
                  <span className={`font-semibold ${matchedMetrics > 0 ? "text-grade-great" : "text-accent"}`}>{matchedMetrics} / {ALL_PFF_METRIC_COLS.length}</span>
                </div>
                <div>
                  <span className="text-muted">Alignment columns matched: </span>
                  <span className={`font-semibold ${matchedAligns > 0 ? "text-grade-great" : "text-accent"}`}>{matchedAligns} / {ALL_PFF_ALIGN_COLS.length}</span>
                </div>
              </div>
              {matchedMetrics === 0 && (
                <p className="mt-2 font-serif text-sm text-accent">Warning: No PFF metric columns were detected. Check that your column headers match the expected PFF format.</p>
              )}
            </div>
          )}

          {/* Preview table */}
          <div className="overflow-x-auto">
            <table className="min-w-full border-collapse font-serif tabular-nums">
              <thead>
                <tr className="border-b-[1.5px] border-ink">
                  <th scope="col" className={`${previewTh} text-muted`}>#</th>
                  {config.requiredColumns.map((col) => (
                    mapping[col.key] && (
                      <th key={col.key} scope="col" className={`${previewTh} text-muted`}>
                        {col.label}
                      </th>
                    )
                  ))}
                  {extraPreviewCols.map((col) => (
                    <th key={col} scope="col" className={`${previewTh} text-grade-elite`}>
                      {col}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="[&>tr:last-child]:border-b-[1.5px] [&>tr:last-child]:border-ink">
                {csvRows.slice(0, 20).map((row, i) => (
                  <tr key={i} className="board-row border-b border-rule">
                    <td className="py-1.5 pr-4 text-sm text-muted">{i + 1}</td>
                    {config.requiredColumns.map((col) => (
                      mapping[col.key] && (
                        <td key={col.key} className="py-1.5 pr-4 text-sm text-ink">
                          {row[mapping[col.key]] || <span className="text-muted">—</span>}
                        </td>
                      )
                    ))}
                    {extraPreviewCols.map((col) => (
                      <td key={col} className="py-1.5 pr-4 text-sm text-grade-elite">
                        {row[col] || <span className="text-muted">—</span>}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {csvRows.length > 20 && (
            <p className="mt-2 font-serif text-sm italic text-muted">
              Showing 20 of {csvRows.length} rows
            </p>
          )}

          <div className="mt-6 flex flex-wrap items-center gap-x-5 gap-y-3">
            <button
              type="button"
              onClick={handleImport}
              disabled={importing}
              className={primaryButton}
            >
              {importing ? "Importing..." : `Import ${csvRows.length} Rows`}
            </button>
            <button
              type="button"
              onClick={() => setStep("map-columns")}
              disabled={importing}
              className={textButton}
            >
              ← Edit Mapping
            </button>
          </div>
        </section>
        );
      })()}

      {/* ──────── STEP 5: Done ──────── */}
      {step === "done" && result && (
        <div className="space-y-6">
          <section className="border-t border-ink pt-4">
            <h2 className="font-serif text-2xl text-ink">
              {result.errors.length === 0 ? (
                <><span className="label-caps mr-2 text-[11px] text-grade-great">Done</span>Import Complete</>
              ) : (
                <><span className="label-caps mr-2 text-[11px] text-grade-good">Warning</span>Import Complete with Warnings</>
              )}
            </h2>

            <dl className="mt-4 grid max-w-md grid-cols-3 gap-x-6 border-y border-rule py-4">
              <div>
                <dt className="label-caps text-[11px] text-muted">Inserted</dt>
                <dd className="mt-1 font-serif text-[28px] leading-none tabular-nums text-grade-great">{result.inserted}</dd>
              </div>
              <div>
                <dt className="label-caps text-[11px] text-muted">Updated</dt>
                <dd className="mt-1 font-serif text-[28px] leading-none tabular-nums text-grade-elite">{result.updated}</dd>
              </div>
              <div>
                <dt className="label-caps text-[11px] text-muted">Skipped</dt>
                <dd className="mt-1 font-serif text-[28px] leading-none tabular-nums text-muted">{result.skipped}</dd>
              </div>
            </dl>

            {result.errors.length > 0 && (
              <div className="mt-5">
                <h3 className={`${sectionHeading} mb-2`}>
                  <span className="text-grade-good">Errors ({result.errors.length})</span>
                </h3>
                <div className="max-h-40 space-y-1 overflow-y-auto border border-rule bg-paper-light p-3 font-mono text-[12.5px] leading-relaxed text-ink">
                  {result.errors.map((err, i) => (
                    <div key={i}>{err}</div>
                  ))}
                </div>
              </div>
            )}
          </section>

          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={reset}
              className={primaryButton}
            >
              ↩ Upload More Data
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
