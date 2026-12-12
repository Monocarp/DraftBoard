"use client";

import { useState, useRef } from "react";
import Papa from "papaparse";
import {
  addCorrection,
  deleteCorrection,
  bulkAddCorrections,
  searchPlayersForCorrection,
  auditCorrections,
  mergeAllDuplicates,
} from "./actions";
import type { NameCorrection, AuditResult, MergeResult } from "./actions";

// ─── Helpers ────────────────────────────────────────────────────────────────

function toSlug(name: string) {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

// ─── Shared classes ─────────────────────────────────────────────────────────

const primaryButton =
  "label-caps bg-ink px-4 py-2.5 text-[13px] text-paper transition-colors hover:bg-accent disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-ink";

const secondaryButton =
  "label-caps shrink-0 border border-ink px-4 py-2.5 text-[13px] text-ink transition-colors hover:bg-paper-deep disabled:cursor-not-allowed disabled:opacity-50";

const statusBox = "border border-rule bg-paper-light px-4 py-3 font-serif text-[15px] text-ink";

const labelClass = "label-caps mb-1.5 block text-[11px] text-muted";

const inputClass =
  "w-full border border-rule bg-paper-light px-3 py-2 font-serif text-[15px] text-ink placeholder:text-faint transition-colors focus:border-ink focus:outline-none";

const th = "label-caps pb-2.5 pr-4 text-left text-[11px] font-semibold text-muted";

// ─── Component ──────────────────────────────────────────────────────────────

export function CorrectionsManager({
  corrections: initialCorrections,
}: {
  corrections: NameCorrection[];
}) {
  const [corrections, setCorrections] = useState(initialCorrections);
  const [search, setSearch] = useState("");
  const [showAdd, setShowAdd] = useState(false);
  const [showImport, setShowImport] = useState(false);

  // Add form state
  const [variantName, setVariantName] = useState("");
  const [playerQuery, setPlayerQuery] = useState("");
  const [playerResults, setPlayerResults] = useState<{ slug: string; name: string; position: string | null }[]>([]);
  const [selectedPlayer, setSelectedPlayer] = useState<{ slug: string; name: string } | null>(null);
  const [addError, setAddError] = useState("");
  const [adding, setAdding] = useState(false);

  // Import state
  const [importResult, setImportResult] = useState<{ inserted: number; skipped: number; errors: string[] } | null>(null);
  const [importing, setImporting] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Delete state
  const [deleteId, setDeleteId] = useState<string | null>(null);

  // Audit state
  const [auditing, setAuditing] = useState(false);
  const [auditResult, setAuditResult] = useState<AuditResult | null>(null);
  const [merging, setMerging] = useState(false);
  const [mergeResult, setMergeResult] = useState<MergeResult | null>(null);

  const handleAudit = async () => {
    setAuditing(true);
    setAuditResult(null);
    setMergeResult(null);
    try {
      const result = await auditCorrections();
      setAuditResult(result);
    } catch (err) {
      console.error(err);
    }
    setAuditing(false);
  };

  const handleMerge = async () => {
    setMerging(true);
    setMergeResult(null);
    try {
      const result = await mergeAllDuplicates();
      setMergeResult(result);
      setAuditResult(null); // Clear audit since duplicates are resolved
    } catch (err) {
      console.error(err);
    }
    setMerging(false);
  };

  // Filter corrections
  const filtered = corrections.filter((c) => {
    if (!search) return true;
    const q = search.toLowerCase();
    return (
      c.variant_name.toLowerCase().includes(q) ||
      c.canonical_slug.includes(q) ||
      (c.canonical_name ?? "").toLowerCase().includes(q)
    );
  });

  // ─── Add correction ────────────────────────────────────────────────────

  const handlePlayerSearch = async (query: string) => {
    setPlayerQuery(query);
    setSelectedPlayer(null);
    if (query.length < 2) { setPlayerResults([]); return; }
    const results = await searchPlayersForCorrection(query);
    setPlayerResults(results);
  };

  const handleAdd = async () => {
    if (!variantName.trim()) { setAddError("Enter the variant name."); return; }
    if (!selectedPlayer) { setAddError("Select a target player."); return; }

    setAdding(true);
    setAddError("");

    const res = await addCorrection(variantName.trim(), selectedPlayer.slug);
    if (res.success) {
      setCorrections((prev) => [
        ...prev,
        {
          id: crypto.randomUUID(),
          variant_name: variantName.trim(),
          canonical_slug: selectedPlayer.slug,
          canonical_name: selectedPlayer.name,
          created_at: new Date().toISOString(),
        },
      ]);
      setVariantName("");
      setPlayerQuery("");
      setSelectedPlayer(null);
      setShowAdd(false);
    } else {
      setAddError(res.error ?? "Failed to add correction.");
    }
    setAdding(false);
  };

  // ─── Delete correction ─────────────────────────────────────────────────

  const handleDelete = async (id: string) => {
    const res = await deleteCorrection(id);
    if (res.success) {
      setCorrections((prev) => prev.filter((c) => c.id !== id));
      setDeleteId(null);
    }
  };

  // ─── Import from CSV ───────────────────────────────────────────────────

  const handleImportFile = (file: File) => {
    Papa.parse(file, {
      header: true,
      skipEmptyLines: true,
      complete: async (results) => {
        const rows = results.data as Record<string, string>[];
        if (rows.length === 0) return;

        // Detect columns: look for "Incorrect"/"Correct" or "variant"/"canonical"
        const headers = results.meta.fields || [];
        let variantCol = headers.find((h) =>
          /incorrect|variant|from|wrong|alt/i.test(h)
        );
        let canonicalCol = headers.find((h) =>
          /correct|canonical|to|proper|right/i.test(h)
        );

        // Fallback to first two columns
        if (!variantCol && headers.length >= 2) variantCol = headers[0];
        if (!canonicalCol && headers.length >= 2) canonicalCol = headers[1];

        if (!variantCol || !canonicalCol) {
          setImportResult({ inserted: 0, skipped: 0, errors: ["Could not detect Incorrect/Correct columns."] });
          return;
        }

        // Build corrections: canonical is the player slug
        const corrections = rows
          .filter((r) => r[variantCol!]?.trim() && r[canonicalCol!]?.trim())
          .map((r) => ({
            variant_name: r[variantCol!].trim(),
            canonical_slug: toSlug(r[canonicalCol!].trim()),
          }));

        setImporting(true);
        const res = await bulkAddCorrections(corrections);
        setImportResult(res);
        setImporting(false);

        // Refresh the list
        window.location.reload();
      },
    });
  };

  // ─── Render ─────────────────────────────────────────────────────────────

  return (
    <div className="space-y-8">
      {/* Stats + actions bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="font-serif text-[15px] text-muted">
          <span className="font-semibold tabular-nums text-ink">{corrections.length}</span> corrections
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => { setShowImport(!showImport); setShowAdd(false); }}
            aria-expanded={showImport}
            className={`label-caps border border-ink px-4 py-2.5 text-[13px] text-ink transition-colors hover:bg-paper-deep ${showImport ? "bg-paper-deep" : ""}`}
          >
            Import CSV
          </button>
          <button
            onClick={() => { setShowAdd(!showAdd); setShowImport(false); }}
            aria-expanded={showAdd}
            className={primaryButton}
          >
            + Add Correction
          </button>
        </div>
      </div>

      {/* Audit & Merge panel */}
      <section className="border-t border-ink pt-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="label-caps text-[13px] text-ink">Database Audit</h2>
            <p className="mt-1 font-serif text-sm italic text-muted">
              Scan for duplicate players created before corrections were added, and merge their data.
            </p>
          </div>
          <button
            onClick={handleAudit}
            disabled={auditing}
            className={secondaryButton}
          >
            {auditing ? "Scanning..." : "Run Audit"}
          </button>
        </div>

        {auditResult && (
          <div className="mt-4 space-y-3" aria-live="polite">
            {auditResult.skipped.length > 0 && (
              <div className={statusBox}>
                <p>
                  <span className="label-caps mr-2 text-[11px] text-muted">Not merged</span>
                  {auditResult.skipped.length} correction{auditResult.skipped.length > 1 ? "s" : ""} name a different real player
                </p>
                <div className="mt-2 space-y-1">
                  {auditResult.skipped.map((s, i) => (
                    <p key={i} className="text-sm text-muted">
                      <span className="font-mono text-[12.5px] text-ink">{s.variantName}</span> ({s.variantInfo}) →{" "}
                      <span className="font-mono text-[12.5px] text-ink">{s.canonicalName}</span> ({s.canonicalInfo}): {s.reason}
                    </p>
                  ))}
                </div>
              </div>
            )}
            {auditResult.duplicates.length === 0 ? (
              <div className={statusBox}>
                <span className="label-caps mr-2 text-[11px] text-grade-great">Done</span>
                No duplicates to merge.
              </div>
            ) : (
              <>
                <div className={statusBox}>
                  <p>
                    <span className="label-caps mr-2 text-[11px] text-grade-good">Needs review</span>
                    Found {auditResult.duplicates.length} duplicate{auditResult.duplicates.length > 1 ? "s" : ""} — {auditResult.totalRowsToMove} data row{auditResult.totalRowsToMove !== 1 ? "s" : ""} to move
                  </p>
                </div>

                <ul className="border-y border-rule divide-y divide-rule">
                  {auditResult.duplicates.map((dup, i) => (
                    <li key={i} className="py-2.5">
                      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 font-serif text-[15px]">
                        <span className="font-mono text-[13px] text-accent">{dup.variantName}</span>
                        <span className="text-sm text-muted">{dup.variantInfo}</span>
                        <span className="text-muted" aria-hidden="true">→</span>
                        <span className="font-mono text-[13px] text-grade-great">{dup.canonicalName}</span>
                        <span className="text-sm text-muted">{dup.canonicalInfo}</span>
                      </div>
                      {dup.details.length > 0 ? (
                        <div className="mt-1.5 flex flex-wrap gap-2">
                          {dup.details.map((d) => (
                            <span key={d.table} className="border border-rule px-1.5 py-0.5 font-mono text-[12px] text-muted">
                              {d.table}: <span className="tabular-nums text-ink">{d.count}</span>
                            </span>
                          ))}
                        </div>
                      ) : (
                        <p className="mt-1 font-serif text-sm italic text-muted">No data rows (empty duplicate — will be deleted)</p>
                      )}
                    </li>
                  ))}
                </ul>

                <button
                  onClick={handleMerge}
                  disabled={merging}
                  className={primaryButton}
                >
                  {merging ? "Merging..." : `Merge All (${auditResult.duplicates.length} duplicate${auditResult.duplicates.length > 1 ? "s" : ""})`}
                </button>
              </>
            )}
          </div>
        )}

        {mergeResult && (
          <div className="mt-4" aria-live="polite">
            <div className={statusBox}>
              <p>
                <span className={`label-caps mr-2 text-[11px] ${mergeResult.errors.length > 0 ? "text-grade-good" : "text-grade-great"}`}>
                  {mergeResult.errors.length > 0 ? "Warning" : "Done"}
                </span>
                Merged {mergeResult.merged} duplicate{mergeResult.merged !== 1 ? "s" : ""} — moved {mergeResult.moved} data row{mergeResult.moved !== 1 ? "s" : ""}, deleted {mergeResult.deleted} player record{mergeResult.deleted !== 1 ? "s" : ""}
              </p>
              {mergeResult.errors.length > 0 && (
                <div className="mt-2 space-y-1">
                  {mergeResult.errors.map((e, i) => (
                    <p key={i} className="text-sm text-accent">• {e}</p>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </section>

      {/* Import CSV panel */}
      {showImport && (
        <section className="border-t border-ink pt-4">
          <h2 className="label-caps text-[13px] text-ink">Import Corrections from CSV</h2>
          <p className="mt-1 mb-3 font-serif text-sm italic text-muted">
            Upload a CSV with <code className="font-mono text-[12.5px] not-italic text-ink">Incorrect</code> and <code className="font-mono text-[12.5px] not-italic text-ink">Correct</code> columns.
            The &ldquo;Correct&rdquo; name will be converted to a slug for matching.
          </p>

          <input
            ref={fileInputRef}
            type="file"
            accept=".csv,.tsv,.xlsx,.xls"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) handleImportFile(f);
            }}
          />
          <button
            onClick={() => fileInputRef.current?.click()}
            disabled={importing}
            className="border border-dashed border-ink/40 bg-paper-light px-6 py-3 font-serif text-[15px] text-muted transition-colors hover:border-ink hover:text-ink disabled:cursor-not-allowed disabled:opacity-50"
          >
            {importing ? "Importing..." : "Choose File"}
          </button>

          {importResult && (
            <div className={`mt-3 ${statusBox}`} aria-live="polite">
              <span className="text-grade-great">{importResult.inserted} added</span>
              {importResult.skipped > 0 && (
                <span className="ml-3 text-muted">{importResult.skipped} already existed</span>
              )}
              {importResult.errors.length > 0 && (
                <div className="mt-2 text-sm text-accent">
                  {importResult.errors.map((e, i) => <div key={i}>{e}</div>)}
                </div>
              )}
            </div>
          )}
        </section>
      )}

      {/* Add single correction panel */}
      {showAdd && (
        <section className="border-t border-ink pt-4">
          <h2 className="label-caps mb-3 text-[13px] text-ink">Add Name Correction</h2>

          {addError && (
            <div role="alert" className={`mb-3 ${statusBox}`}>
              <span className="label-caps mr-2 text-[11px] text-accent">Error</span>
              {addError}
            </div>
          )}

          <div className="space-y-3">
            <div>
              <label htmlFor="correction-variant-name" className={labelClass}>Variant Name (the &ldquo;wrong&rdquo; name that appears in uploads)</label>
              <input
                id="correction-variant-name"
                type="text"
                value={variantName}
                onChange={(e) => setVariantName(e.target.value)}
                placeholder='e.g. "Cam Ward" or "JaKobi Lane"'
                className={`max-w-md ${inputClass}`}
              />
            </div>

            <div className="relative">
              <label htmlFor="correction-player-search" className={labelClass}>Maps to player</label>
              {selectedPlayer ? (
                <div className="flex flex-wrap items-center gap-2">
                  <span className="border border-rule bg-paper-light px-3 py-2 font-serif text-[15px] font-semibold text-grade-great">
                    ✓ {selectedPlayer.name} <span className="font-mono text-[12.5px] font-normal text-muted">({selectedPlayer.slug})</span>
                  </span>
                  <button
                    onClick={() => { setSelectedPlayer(null); setPlayerQuery(""); }}
                    aria-label="Clear selected player"
                    className="px-1.5 py-1 font-serif text-sm text-muted transition-colors hover:text-accent"
                  >
                    ✕
                  </button>
                </div>
              ) : (
                <>
                  <input
                    id="correction-player-search"
                    type="text"
                    value={playerQuery}
                    onChange={(e) => handlePlayerSearch(e.target.value)}
                    placeholder="Search for the correct player..."
                    className={`max-w-md ${inputClass}`}
                  />
                  {playerResults.length > 0 && (
                    <div className="absolute z-10 mt-1 max-h-48 w-full max-w-md overflow-y-auto border border-ink bg-paper-light">
                      {playerResults.map((p) => (
                        <button
                          key={p.slug}
                          onClick={() => {
                            setSelectedPlayer({ slug: p.slug, name: p.name });
                            setPlayerResults([]);
                            setPlayerQuery(p.name);
                          }}
                          className="flex w-full items-center justify-between px-3 py-2 text-left font-serif text-[15px] text-ink transition-colors hover:bg-paper-deep"
                        >
                          <span>{p.name}</span>
                          <span className="label-caps text-[11px] text-muted">{p.position}</span>
                        </button>
                      ))}
                    </div>
                  )}
                </>
              )}
            </div>

            <button
              onClick={handleAdd}
              disabled={adding}
              className={primaryButton}
            >
              {adding ? "Adding..." : "Add Correction"}
            </button>
          </div>
        </section>
      )}

      {/* Search + corrections list */}
      <div>
        <label className="mb-4 block w-full max-w-sm">
          <span className="sr-only">Search corrections</span>
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search corrections..."
            className="w-full border-0 border-b border-ink bg-transparent px-0.5 py-2 font-serif text-base italic text-ink placeholder:text-faint focus:border-accent focus:outline-none"
          />
        </label>

        <div className="overflow-x-auto">
          <table className="w-full border-collapse font-serif tabular-nums">
            <thead>
              <tr className="border-b-[1.5px] border-ink">
                <th scope="col" className={th}>Variant Name</th>
                <th scope="col" className={th}>→</th>
                <th scope="col" className={th}>Canonical Player</th>
                <th scope="col" className={th}>Slug</th>
                <th scope="col" className={`${th} w-20 text-right`}><span className="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody className="[&>tr:last-child]:border-b-[1.5px] [&>tr:last-child]:border-ink">
              {filtered.length === 0 ? (
                <tr className="border-b border-rule">
                  <td colSpan={5} className="py-8 text-center font-serif text-[15px] italic text-muted">
                    {search ? "No corrections match your search." : "No corrections yet. Add one or import from CSV."}
                  </td>
                </tr>
              ) : (
                filtered.map((c) => (
                  <tr key={c.id} className="board-row border-b border-rule">
                    <td className="py-2 pr-4 font-mono text-[12.5px] text-ink">{c.variant_name}</td>
                    <td className="py-2 pr-4 text-[15px] text-muted">→</td>
                    <td className="py-2 pr-4 text-[15px] font-semibold text-ink">{c.canonical_name ?? c.canonical_slug}</td>
                    <td className="py-2 pr-4 font-mono text-[12.5px] text-muted">{c.canonical_slug}</td>
                    <td className="py-2 text-right">
                      {deleteId === c.id ? (
                        <div className="flex items-center justify-end gap-2">
                          <button
                            onClick={() => handleDelete(c.id)}
                            className="label-caps bg-accent px-2.5 py-1.5 text-[11px] text-paper transition-colors hover:bg-ink"
                          >
                            Delete
                          </button>
                          <button
                            onClick={() => setDeleteId(null)}
                            className="label-caps px-2 py-1.5 text-[11px] text-muted transition-colors hover:text-ink"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <button
                          onClick={() => setDeleteId(c.id)}
                          aria-label={`Delete correction for ${c.variant_name}`}
                          className="px-1.5 font-serif text-lg leading-none text-muted transition-colors hover:text-accent"
                        >
                          ×
                        </button>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Info box */}
      <section className="border-t border-ink pt-4">
        <h2 className="label-caps mb-2 text-[13px] text-ink">How Name Normalization Works</h2>
        <div className="space-y-1.5 font-serif text-[15px] text-muted">
          <p>During upload, player names are automatically normalized before matching:</p>
          <ol className="ml-2 list-inside list-decimal space-y-1">
            <li><strong className="font-semibold text-ink">Periods removed</strong> — &ldquo;Jr.&rdquo; → &ldquo;Jr&rdquo;, &ldquo;T.J.&rdquo; → &ldquo;TJ&rdquo;, &ldquo;K.C.&rdquo; → &ldquo;KC&rdquo;</li>
            <li><strong className="font-semibold text-ink">Corrections table</strong> — Exact variant → canonical player match</li>
            <li><strong className="font-semibold text-ink">Exact slug match</strong> — Name converted to slug, matched against DB</li>
            <li><strong className="font-semibold text-ink">Compact matching</strong> — Strips apostrophes/hyphens for comparison, so &ldquo;JaKobi&rdquo; matches &ldquo;Ja&apos;Kobi&rdquo;</li>
            <li><strong className="font-semibold text-ink">Auto-create</strong> — If still no match, a new player record is created</li>
          </ol>
        </div>
      </section>
    </div>
  );
}
