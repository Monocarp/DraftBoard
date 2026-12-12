"use client";

import { useState } from "react";
import { savePlayer, deletePlayer, createProfile } from "./actions";
import { SkillsTraitsEditor } from "./SkillsTraitsEditor";

const POSITION_TEMPLATES = [
  "CB", "SAF", "DT", "EDGE", "LB", "OL", "OT", "IOL", "QB", "RB", "WR", "TE",
] as const;

/** Normalize position for template auto-detection.
 *  Maps to PFF template keys: EDGE, DT, SAF, IOL, OT, LB, RB, etc. */
function normalizePosition(pos: string): string {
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

function resolveTemplate(pos: string): string | null {
  const norm = normalizePosition(pos);
  if ((POSITION_TEMPLATES as readonly string[]).includes(norm)) return norm;
  return null;
}

/* ─── Shared classes ────────────────────────────────────────────────────── */

const primaryButton =
  "label-caps bg-ink px-4 py-2.5 text-[13px] text-paper transition-colors hover:bg-accent disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-ink";

const labelClass = "label-caps mb-1.5 block text-[11px] text-muted";

const inputClass =
  "w-full border border-rule bg-paper-light px-3 py-2 font-serif text-[15px] text-ink placeholder:text-faint transition-colors focus:border-ink focus:outline-none";

/** Smaller inputs for the repeating injury / media-link rows. */
const rowInputClass =
  "w-full border border-rule bg-paper-light px-2.5 py-1.5 font-serif text-sm text-ink placeholder:text-faint transition-colors focus:border-ink focus:outline-none";

const rowLabelClass = "label-caps mb-1 block text-[11px] text-muted";

const addRowButton =
  "label-caps border border-ink px-2.5 py-1.5 text-[11px] text-ink transition-colors hover:bg-paper-deep";

const removeRowButton =
  "mb-1 px-1.5 py-1 font-serif text-sm text-muted transition-colors hover:text-accent";

interface PlayerData {
  id: string | null;
  name: string;
  slug: string;
  position: string | null;
  college: string | null;
  height: string | null;
  weight: string | null;
  age: number | null;
  dob: string | null;
  year: string | null;
  projected_round: string | null;
  projected_role: string | null;
  ideal_scheme: string | null;
  games: number | null;
  snaps: number | null;
  strengths: string | null;
  weaknesses: string | null;
  accolades: string | null;
  player_summary: string | null;
  overview: Record<string, string | null>;
  site_ratings: Record<string, string | null>;
  pff_scores: Record<string, unknown>;
  athletic_scores: Record<string, unknown>;
  draftbuzz_grades: Record<string, number | null>;
  alignments: Record<string, unknown>;
  skills_traits: Record<string, unknown>;
  injuries: { detail: string; recovery_time: string | null; year: string | null }[];
  media_links: { description: string; source: string | null; url: string }[];
}

export function PlayerEditorForm({ player }: { player: PlayerData }) {
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [showDelete, setShowDelete] = useState(false);
  const [creatingProfile, setCreatingProfile] = useState(false);
  const [selectedTemplate, setSelectedTemplate] = useState<string>(
    player.position ? (resolveTemplate(player.position) || player.position.toUpperCase()) : "",
  );

  const isNew = !player.id;
  const hasProfile = Object.keys(player.overview).length > 0;
  const autoTemplate = player.position ? resolveTemplate(player.position) : null;

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();

    // Validate all JSON fields before submitting
    const jsonFieldNames = ["overview", "site_ratings", "pff_scores", "athletic_scores", "draftbuzz_grades", "alignments"];
    const form = e.currentTarget;
    for (const fieldName of jsonFieldNames) {
      const textarea = form.querySelector<HTMLTextAreaElement>(`textarea[name="${fieldName}"]`);
      const val = textarea?.value?.trim();
      if (val && val !== "") {
        try {
          JSON.parse(val);
        } catch {
          setError(`Invalid JSON in "${fieldName}" field. Please fix the syntax before saving.`);
          return;
        }
      }
    }

    setSaving(true);
    setError(null);

    const formData = new FormData(e.currentTarget);
    try {
      // On success the action redirects away from this page.
      const result = await savePlayer(formData);
      if (result?.error) setError(result.error);
    } catch (err) {
      // Let Next.js handle its redirect; anything else is a real failure.
      if (String((err as { digest?: string })?.digest ?? "").startsWith("NEXT_REDIRECT")) throw err;
      setError(err instanceof Error ? err.message : "Save failed.");
    }
    setSaving(false);
  }

  async function handleDelete() {
    if (!player.id) return;
    setSaving(true);
    try {
      const result = await deletePlayer(player.id, player.slug);
      if (result?.error) {
        setError(result.error);
        setSaving(false);
      } else {
        // Server action calls redirect(), but in case it doesn't:
        window.location.href = "/admin";
      }
    } catch {
      // redirect() throws NEXT_REDIRECT which propagates here—that's expected.
      // If we get here and it's not a redirect, show a fallback.
      window.location.href = "/admin";
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-8">
      {player.id && <input type="hidden" name="playerId" value={player.id} />}

      {/* Header */}
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <p className="label-caps text-xs tracking-[0.14em] text-accent">Admin · Players &amp; boards</p>
          <h1 className="mt-2 font-serif text-[32px] sm:text-[40px] font-normal leading-tight tracking-[-0.015em] text-ink">
            {isNew ? "Create New Player" : `Edit: ${player.name}`}
          </h1>
        </div>
        <div className="flex flex-wrap gap-2">
          {!isNew && (
            <a
              href={`/player/${player.slug}`}
              target="_blank"
              className="label-caps border border-ink px-4 py-2.5 text-[13px] text-ink transition-colors hover:bg-paper-deep"
            >
              View Profile ↗
            </a>
          )}
          <button
            type="submit"
            disabled={saving}
            className={primaryButton}
          >
            {saving ? "Saving…" : isNew ? "Create Player" : "Save Changes"}
          </button>
        </div>
      </header>

      {error && (
        <div role="alert" className="border border-rule bg-paper-light px-4 py-3 font-serif text-[15px] text-ink">
          <span className="label-caps mr-2 text-[11px] text-accent">Error</span>
          {error}
        </div>
      )}

      {/* Create Profile Banner — shown for existing players without a profile */}
      {!isNew && !hasProfile && (
        <div className="border border-rule bg-paper-light px-5 py-4">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
            <div>
              <h2 className="flex items-center gap-2 font-serif text-xl text-ink">
                <svg className="h-5 w-5 text-accent" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
                </svg>
                No Profile Yet
              </h2>
              <p className="mt-1 font-serif text-[15px] text-muted">
                Create a profile to make this player visible on the public Players page.
                {autoTemplate && (
                  <span className="text-accent"> Auto-detected template: <strong className="font-semibold">{autoTemplate}</strong></span>
                )}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <select
                value={selectedTemplate}
                onChange={(e) => setSelectedTemplate(e.target.value)}
                aria-label="Profile template"
                className="border border-rule bg-paper-light px-3 py-2 font-serif text-[15px] text-ink transition-colors focus:border-ink focus:outline-none"
              >
                <option value="">— Template —</option>
                {POSITION_TEMPLATES.map((t) => (
                  <option key={t} value={t}>{t}</option>
                ))}
              </select>
              <button
                type="button"
                disabled={creatingProfile}
                onClick={async () => {
                  setCreatingProfile(true);
                  setError(null);
                  const result = await createProfile(player.id!, selectedTemplate || undefined);
                  if (result?.error) {
                    setError(result.error);
                    setCreatingProfile(false);
                  } else {
                    // Redirect to refresh the page with new profile data
                    window.location.reload();
                  }
                }}
                className={`${primaryButton} whitespace-nowrap`}
              >
                {creatingProfile ? "Creating…" : "Create Profile"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Basic Info */}
      <Section title="Basic Information">
        <div className="grid grid-cols-2 gap-x-4 gap-y-3 md:grid-cols-3 lg:grid-cols-4">
          <Field label="Name" name="name" defaultValue={player.name} required className="col-span-2 md:col-span-1" />
          <Field label="Slug" name="slug" defaultValue={player.slug} placeholder="auto-generated from name" className="col-span-2 md:col-span-1" />
          <Field label="Position" name="position" defaultValue={player.position ?? ""} placeholder="e.g. QB, WR, ED" />
          <Field label="College" name="college" defaultValue={player.college ?? ""} />
          <Field label="Height" name="height" defaultValue={player.height ?? ""} placeholder={'e.g. 6\'2"'} />
          <Field label="Weight" name="weight" defaultValue={player.weight ?? ""} placeholder="e.g. 215 lbs" />
          <Field label="Age" name="age" type="number" defaultValue={player.age ?? ""} />
          <Field label="Date of Birth" name="dob" defaultValue={player.dob ?? ""} placeholder="e.g. 1/15/2004" />
          <Field label="Year" name="year" defaultValue={player.year ?? ""} placeholder="e.g. Jr, Sr, rSr" />
          <Field label="Projected Round" name="projected_round" defaultValue={player.projected_round ?? ""} placeholder="e.g. 1, 2, 3-4" />
          <Field label="Projected Role" name="projected_role" defaultValue={player.projected_role ?? ""} />
          <Field label="Ideal Scheme" name="ideal_scheme" defaultValue={player.ideal_scheme ?? ""} />
          <Field label="Games" name="games" type="number" defaultValue={player.games ?? ""} />
          <Field label="Snaps" name="snaps" type="number" defaultValue={player.snaps ?? ""} />
        </div>
      </Section>

      {/* Scouting Notes */}
      <Section title="Scouting Notes">
        <TextArea label="Player Summary" name="player_summary" defaultValue={player.player_summary ?? ""} rows={4} />
        <div className="mt-3 grid grid-cols-1 gap-x-4 gap-y-3 lg:grid-cols-2">
          <TextArea label="Strengths" name="strengths" defaultValue={player.strengths ?? ""} rows={6} />
          <TextArea label="Weaknesses" name="weaknesses" defaultValue={player.weaknesses ?? ""} rows={6} />
        </div>
        <TextArea label="Accolades" name="accolades" defaultValue={player.accolades ?? ""} rows={3} className="mt-3" />
      </Section>

      {/* Injury History */}
      <Section title="Injury History">
        <InjuryHistoryEditor defaultValue={player.injuries} />
      </Section>

      {/* Media Links */}
      <Section title="Media Links">
        <MediaLinksEditor defaultValue={player.media_links} />
      </Section>

      {/* Skills & Traits */}
      <Section title="Skills & Traits">
        <SkillsTraitsEditor defaultValue={player.skills_traits as Record<string, { positives: string | null; negatives: string | null }>} />
      </Section>

      {/* JSON Fields */}
      <Section title="Advanced Data (JSON)">
        <p className="mb-4 font-serif text-sm italic text-muted">
          These fields store structured data as JSON. Edit carefully — invalid JSON will be replaced with empty objects.
        </p>
        <div className="grid grid-cols-1 items-start gap-x-4 gap-y-3 lg:grid-cols-2">
          <JsonField label="Overview" name="overview" defaultValue={player.overview} />
          <JsonField label="Site Ratings" name="site_ratings" defaultValue={player.site_ratings} />
          <JsonField label="PFF Scores" name="pff_scores" defaultValue={player.pff_scores} />
          <JsonField label="Athletic Scores" name="athletic_scores" defaultValue={player.athletic_scores} />
          <JsonField label="DraftBuzz Grades" name="draftbuzz_grades" defaultValue={player.draftbuzz_grades} />
          <JsonField label="Alignments" name="alignments" defaultValue={player.alignments} />
        </div>
      </Section>

      {/* Save / Delete */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-t border-ink pt-4">
        <div>
          {!isNew && (
            <>
              {!showDelete ? (
                <button
                  type="button"
                  onClick={() => setShowDelete(true)}
                  className="font-serif text-[15px] text-accent underline-offset-2 transition-colors hover:underline"
                >
                  Delete player…
                </button>
              ) : (
                <div className="flex flex-wrap items-center gap-3">
                  <span className="font-serif text-[15px] text-accent">Delete this player and all related data?</span>
                  <button
                    type="button"
                    onClick={handleDelete}
                    disabled={saving}
                    className="label-caps bg-accent px-2.5 py-1.5 text-[11px] text-paper transition-colors hover:bg-ink disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-accent"
                  >
                    Yes, Delete
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowDelete(false)}
                    className="label-caps px-2.5 py-1.5 text-[11px] text-muted transition-colors hover:text-ink"
                  >
                    Cancel
                  </button>
                </div>
              )}
            </>
          )}
        </div>

        <button
          type="submit"
          disabled={saving}
          className={primaryButton}
        >
          {saving ? "Saving…" : isNew ? "Create Player" : "Save Changes"}
        </button>
      </div>
    </form>
  );
}

/* ─── Sub-components ────────────────────────────────────────────────────── */

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="border-t border-ink pt-4">
      <h2 className="label-caps mb-4 text-[13px] text-ink">{title}</h2>
      {children}
    </section>
  );
}

function Field({
  label, name, defaultValue, placeholder, type = "text", required, className = "",
}: {
  label: string; name: string; defaultValue?: string | number; placeholder?: string; type?: string; required?: boolean; className?: string;
}) {
  return (
    <div className={className}>
      <label htmlFor={name} className={labelClass}>
        {label}
      </label>
      <input
        id={name}
        name={name}
        type={type}
        defaultValue={defaultValue}
        placeholder={placeholder}
        required={required}
        className={`${inputClass}${type === "number" ? " tabular-nums" : ""}`}
      />
    </div>
  );
}

function TextArea({
  label, name, defaultValue, rows = 4, className = "",
}: {
  label: string; name: string; defaultValue?: string; rows?: number; className?: string;
}) {
  return (
    <div className={className}>
      <label htmlFor={name} className={labelClass}>
        {label}
      </label>
      <textarea
        id={name}
        name={name}
        defaultValue={defaultValue}
        rows={rows}
        className={`${inputClass} leading-relaxed`}
      />
    </div>
  );
}

function JsonField({
  label, name, defaultValue,
}: {
  label: string; name: string; defaultValue: unknown;
}) {
  const isEmpty = !defaultValue || JSON.stringify(defaultValue) === "{}";

  return (
    <div>
      <label htmlFor={name} className={labelClass}>
        {label}
        {isEmpty && <span className="ml-1.5 font-serif text-[13px] font-normal normal-case italic tracking-normal text-muted">(empty)</span>}
      </label>
      <textarea
        id={name}
        name={name}
        defaultValue={isEmpty ? "" : JSON.stringify(defaultValue, null, 2)}
        rows={isEmpty ? 2 : Math.min(12, JSON.stringify(defaultValue, null, 2).split("\n").length + 1)}
        className="w-full border border-rule bg-paper-light px-3 py-2 font-mono text-[12.5px] leading-relaxed text-ink placeholder:text-faint transition-colors focus:border-ink focus:outline-none"
        placeholder="{}"
      />
    </div>
  );
}

function InjuryHistoryEditor({
  defaultValue,
}: {
  defaultValue: { detail: string; recovery_time: string | null; year: string | null }[];
}) {
  const [entries, setEntries] = useState(defaultValue.length > 0 ? defaultValue : []);

  const addEntry = () =>
    setEntries([...entries, { detail: "", recovery_time: null, year: null }]);

  const removeEntry = (index: number) =>
    setEntries(entries.filter((_, i) => i !== index));

  const updateEntry = (index: number, field: string, value: string) => {
    setEntries(entries.map((e, i) =>
      i === index ? { ...e, [field]: value || null } : e
    ));
  };

  return (
    <div>
      {/* Hidden field carries the JSON to the form submission */}
      <input type="hidden" name="injuries" value={JSON.stringify(entries)} />

      {entries.length === 0 ? (
        <p className="mb-3 font-serif text-[15px] italic text-muted">No injuries recorded.</p>
      ) : (
        <div className="mb-3 space-y-3">
          {entries.map((entry, i) => (
            <div key={i} className="flex items-end gap-2">
              <div className="grid flex-1 grid-cols-1 gap-x-3 gap-y-2 sm:grid-cols-3">
                <div>
                  <label className={rowLabelClass}>Injury Detail</label>
                  <input
                    type="text"
                    value={entry.detail}
                    onChange={(e) => updateEntry(i, "detail", e.target.value)}
                    placeholder="e.g. Torn ACL (Left Knee)"
                    className={rowInputClass}
                  />
                </div>
                <div>
                  <label className={rowLabelClass}>Recovery Time</label>
                  <input
                    type="text"
                    value={entry.recovery_time ?? ""}
                    onChange={(e) => updateEntry(i, "recovery_time", e.target.value)}
                    placeholder="e.g. 6-9 months"
                    className={rowInputClass}
                  />
                </div>
                <div>
                  <label className={rowLabelClass}>Year</label>
                  <input
                    type="text"
                    value={entry.year ?? ""}
                    onChange={(e) => updateEntry(i, "year", e.target.value)}
                    placeholder="e.g. 2024"
                    className={rowInputClass}
                  />
                </div>
              </div>
              <button
                type="button"
                onClick={() => removeEntry(i)}
                aria-label="Remove injury"
                className={removeRowButton}
              >
                ✕
              </button>
            </div>
          ))}
        </div>
      )}
      <button
        type="button"
        onClick={addEntry}
        className={addRowButton}
      >
        + Add Injury
      </button>
    </div>
  );
}

function MediaLinksEditor({
  defaultValue,
}: {
  defaultValue: { description: string; source: string | null; url: string }[];
}) {
  const [entries, setEntries] = useState(defaultValue.length > 0 ? defaultValue : []);

  const addEntry = () =>
    setEntries([...entries, { description: "", source: null, url: "" }]);

  const removeEntry = (index: number) =>
    setEntries(entries.filter((_, i) => i !== index));

  const updateEntry = (index: number, field: string, value: string) => {
    setEntries(entries.map((e, i) =>
      i === index ? { ...e, [field]: value || null } : e
    ));
  };

  return (
    <div>
      <input type="hidden" name="media_links" value={JSON.stringify(entries)} />

      {entries.length === 0 ? (
        <p className="mb-3 font-serif text-[15px] italic text-muted">No media links.</p>
      ) : (
        <div className="mb-3 space-y-3">
          {entries.map((entry, i) => (
            <div key={i} className="flex items-end gap-2">
              <div className="grid flex-1 grid-cols-1 gap-x-3 gap-y-2 sm:grid-cols-3">
                <div>
                  <label className={rowLabelClass}>Description</label>
                  <input
                    type="text"
                    value={entry.description ?? ""}
                    onChange={(e) => updateEntry(i, "description", e.target.value)}
                    placeholder="e.g. 2025 Season Highlights"
                    className={rowInputClass}
                  />
                </div>
                <div>
                  <label className={rowLabelClass}>Source</label>
                  <input
                    type="text"
                    value={entry.source ?? ""}
                    onChange={(e) => updateEntry(i, "source", e.target.value)}
                    placeholder="e.g. YouTube, ESPN"
                    className={rowInputClass}
                  />
                </div>
                <div>
                  <label className={rowLabelClass}>URL</label>
                  <input
                    type="text"
                    value={entry.url ?? ""}
                    onChange={(e) => updateEntry(i, "url", e.target.value)}
                    placeholder="https://..."
                    className={rowInputClass}
                  />
                </div>
              </div>
              <button
                type="button"
                onClick={() => removeEntry(i)}
                aria-label="Remove media link"
                className={removeRowButton}
              >
                ✕
              </button>
            </div>
          ))}
        </div>
      )}
      <button
        type="button"
        onClick={addEntry}
        className={addRowButton}
      >
        + Add Media Link
      </button>
    </div>
  );
}
