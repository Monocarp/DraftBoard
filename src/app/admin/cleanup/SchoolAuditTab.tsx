"use client";

import { useState } from "react";
import { CANONICAL_COLLEGES } from "@/lib/normalize-college";
import {
  auditSchoolNames,
  applySchoolCorrection,
  dismissSchoolVariant,
  type SchoolVariant,
} from "./actions";

export function SchoolAuditTab() {
  const [loading, setLoading] = useState(false);
  const [variants, setVariants] = useState<SchoolVariant[] | null>(null);
  const [dismissed, setDismissed] = useState<Set<string>>(new Set());
  const [corrected, setCorrected] = useState<Set<string>>(new Set());
  const [acting, setActing] = useState<string | null>(null);
  const [selections, setSelections] = useState<Record<string, string>>({});
  const [customInputs, setCustomInputs] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);

  async function runAudit() {
    setLoading(true);
    setError(null);
    setVariants(null);
    setDismissed(new Set());
    setCorrected(new Set());
    setSelections({});
    setCustomInputs({});
    try {
      const result = await auditSchoolNames();
      setVariants(result);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Audit failed");
    } finally {
      setLoading(false);
    }
  }

  async function handleApply(raw: string) {
    const canonical = selections[raw] === "__custom__"
      ? (customInputs[raw] ?? "").trim()
      : (selections[raw] ?? "").trim();
    if (!canonical) return;
    setActing(raw);
    setError(null);
    try {
      const result = await applySchoolCorrection(raw, canonical);
      if (result.error) {
        setError(result.error);
      } else {
        setCorrected((prev) => new Set(prev).add(raw));
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Apply failed");
    } finally {
      setActing(null);
    }
  }

  async function handleDismiss(raw: string) {
    setActing(raw);
    setError(null);
    try {
      const result = await dismissSchoolVariant(raw);
      if (result.error) {
        setError(result.error);
      } else {
        setDismissed((prev) => new Set(prev).add(raw));
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Dismiss failed");
    } finally {
      setActing(null);
    }
  }

  const pending = variants?.filter((v) => !dismissed.has(v.raw) && !corrected.has(v.raw));

  return (
    <div className="space-y-6">
      {/* Run Audit */}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <button
          type="button"
          onClick={runAudit}
          disabled={loading}
          className="label-caps bg-ink px-4 py-2.5 text-[13px] text-paper transition-colors hover:bg-accent disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-ink"
        >
          {loading ? "Scanning…" : "Run Audit"}
        </button>
        {variants && (
          <span aria-live="polite" className="font-serif text-[15px] italic text-muted">
            Found {variants.length} unrecognized school value{variants.length !== 1 ? "s" : ""}
            {corrected.size > 0 && (
              <span className="not-italic text-grade-great"> · {corrected.size} corrected</span>
            )}
            {dismissed.size > 0 && (
              <span> · {dismissed.size} dismissed</span>
            )}
          </span>
        )}
      </div>

      {error && (
        <div role="alert" className="border border-rule bg-paper-light px-4 py-3 font-serif text-[15px] text-ink">
          <span className="label-caps mr-2 text-[11px] text-accent">Error</span>
          {error}
        </div>
      )}

      {variants && variants.length === 0 && (
        <div className="border border-rule bg-paper-light px-4 py-3 font-serif text-[15px] text-ink">
          <span className="label-caps mr-2 text-[11px] text-grade-great">✓ Done</span>
          All player school names are canonical or already have corrections.
        </div>
      )}

      {variants && variants.length > 0 && pending?.length === 0 && (
        <div className="border border-rule bg-paper-light px-4 py-3 font-serif text-[15px] text-ink">
          <span className="label-caps mr-2 text-[11px] text-grade-great">✓ Done</span>
          All {variants.length} variants reviewed — {corrected.size} corrected, {dismissed.size} dismissed.
        </div>
      )}

      {pending && pending.length > 0 && (
        <ul className="border-y-[1.5px] border-ink divide-y divide-rule">
          {pending.map((v) => {
            const isActing = acting === v.raw;
            const sel = selections[v.raw] ?? "";
            const isCustom = sel === "__custom__";
            const customVal = customInputs[v.raw] ?? "";
            const canApply = sel && (sel !== "__custom__" || customVal.trim().length > 0);

            return (
              <li
                key={v.raw}
                className="py-3"
              >
                <div className="flex items-start justify-between gap-4 flex-wrap">
                  <div className="flex-1 min-w-0">
                    {/* Raw value + affected players */}
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-serif text-base font-semibold text-accent">
                        &quot;{v.raw}&quot;
                      </span>
                      <span className="label-caps border border-rule px-1.5 py-0.5 text-[11px] text-grade-good">
                        {v.playerIds.length} player{v.playerIds.length !== 1 ? "s" : ""}
                      </span>
                    </div>
                    <p className="mt-1 font-serif text-sm italic text-muted">
                      {v.playerNames.slice(0, 5).join(", ")}
                      {v.playerNames.length > 5 && ` + ${v.playerNames.length - 5} more`}
                    </p>

                    {/* Canonical picker */}
                    <div className="mt-3 flex items-center gap-2 flex-wrap">
                      <select
                        value={sel}
                        onChange={(e) => setSelections((prev) => ({ ...prev, [v.raw]: e.target.value }))}
                        disabled={isActing}
                        aria-label={`Canonical school for "${v.raw}"`}
                        className="border border-rule bg-paper-light px-2 py-1.5 font-serif text-sm text-ink focus:border-ink focus:outline-none disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        <option value="">— map to canonical —</option>
                        {CANONICAL_COLLEGES.map((c) => (
                          <option key={c} value={c}>{c}</option>
                        ))}
                        <option value="__custom__">Other (type below)…</option>
                      </select>

                      {isCustom && (
                        <input
                          type="text"
                          value={customVal}
                          onChange={(e) => setCustomInputs((prev) => ({ ...prev, [v.raw]: e.target.value }))}
                          placeholder="Type canonical name…"
                          disabled={isActing}
                          aria-label={`Custom canonical school for "${v.raw}"`}
                          className="w-48 border border-rule bg-paper-light px-2 py-1.5 font-serif text-sm text-ink placeholder:text-faint focus:border-ink focus:outline-none disabled:cursor-not-allowed disabled:opacity-50"
                        />
                      )}
                    </div>
                  </div>

                  {/* Actions */}
                  <div className="flex items-center gap-2 shrink-0 mt-1">
                    <button
                      type="button"
                      onClick={() => handleApply(v.raw)}
                      disabled={isActing || !canApply}
                      className="label-caps bg-ink px-2.5 py-1.5 text-[11px] text-paper transition-colors hover:bg-accent disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-ink"
                    >
                      {isActing ? "Saving…" : "Apply"}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDismiss(v.raw)}
                      disabled={isActing}
                      className="label-caps border border-ink px-2.5 py-1.5 text-[11px] text-ink transition-colors hover:bg-paper-deep disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      Keep as-is
                    </button>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {variants === null && !loading && (
        <div className="max-w-3xl space-y-1 border-t border-rule pt-3 font-serif text-sm text-muted">
          <p>
            <strong className="font-semibold text-ink">What this does:</strong> Scans all player school values and
            finds any that aren&apos;t in the canonical list and don&apos;t already have a correction.
          </p>
          <p>
            For each variant, pick the correct canonical school from the dropdown and click{" "}
            <strong className="font-semibold text-grade-great">Apply</strong> — this writes a correction and back-fills all
            matching players immediately.
          </p>
          <p>
            Click <strong className="font-semibold text-ink">Keep as-is</strong> to dismiss a value you want to leave
            unchanged (it won&apos;t show up again on the next scan).
          </p>
        </div>
      )}
    </div>
  );
}
