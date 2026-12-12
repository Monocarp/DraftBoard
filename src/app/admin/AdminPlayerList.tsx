"use client";

import Link from "next/link";
import { useState } from "react";
import { createProfile } from "./player/actions";

interface AdminPlayer {
  id: string;
  name: string;
  slug: string;
  position: string | null;
  college: string | null;
  year: string | null;
  projected_round: string | null;
  hasProfile: boolean;
}

const th = "label-caps pb-2.5 text-[11px] font-semibold text-muted";
const cell = "py-2 pr-4 text-[15px]";

export function AdminPlayerList({ players }: { players: AdminPlayer[] }) {
  const [search, setSearch] = useState("");
  const [filterProfile, setFilterProfile] = useState<"all" | "with" | "without">("all");
  const [creatingId, setCreatingId] = useState<string | null>(null);

  const filtered = players.filter((p) => {
    const matchesSearch =
      !search ||
      p.name.toLowerCase().includes(search.toLowerCase()) ||
      (p.college && p.college.toLowerCase().includes(search.toLowerCase())) ||
      (p.position && p.position.toLowerCase().includes(search.toLowerCase()));

    const matchesFilter =
      filterProfile === "all" ||
      (filterProfile === "with" && p.hasProfile) ||
      (filterProfile === "without" && !p.hasProfile);

    return matchesSearch && matchesFilter;
  });

  return (
    <div>
      {/* Search & Filter Bar */}
      <div className="mb-4 flex flex-col gap-x-8 gap-y-3 sm:flex-row sm:items-center sm:justify-between">
        <label className="block w-full sm:max-w-md">
          <span className="sr-only">Search players by name, school, or position</span>
          <input
            type="text"
            placeholder="Search players by name, school, or position…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full border-0 border-b border-ink bg-transparent px-0.5 py-2 font-serif text-base italic text-ink placeholder:text-faint focus:border-accent focus:outline-none"
          />
        </label>

        <div role="group" aria-label="Profile" className="flex flex-wrap gap-0.5">
          {(["all", "with", "without"] as const).map((f) => (
            <button
              key={f}
              type="button"
              aria-pressed={filterProfile === f}
              onClick={() => setFilterProfile(f)}
              className={`label-caps px-2.5 py-2 text-xs transition-colors ${
                filterProfile === f
                  ? "bg-ink text-paper"
                  : "text-ink hover:bg-paper-deep"
              }`}
            >
              {f === "all" ? "All" : f === "with" ? "Has Profile" : "No Profile"}
            </button>
          ))}
        </div>
      </div>

      {/* Results count */}
      <p className="mb-3 font-serif text-sm italic text-muted">
        {filtered.length} player{filtered.length !== 1 ? "s" : ""} shown
      </p>

      {/* Player Table */}
      <div className="overflow-x-auto">
        <table className="w-full border-collapse font-serif tabular-nums">
          <thead>
            <tr className="border-b-[1.5px] border-ink">
              <th scope="col" className={`${th} pr-4 text-left`}>Player</th>
              <th scope="col" className={`${th} pr-4 text-left`}>Pos</th>
              <th scope="col" className={`${th} pr-4 text-left hidden sm:table-cell`}>School</th>
              <th scope="col" className={`${th} pr-4 text-left hidden md:table-cell`}>Year</th>
              <th scope="col" className={`${th} pr-4 text-left hidden md:table-cell`}>Proj Rd</th>
              <th scope="col" className={`${th} pr-4 text-left`}>Profile</th>
              <th scope="col" className={`${th} text-right`}>Actions</th>
            </tr>
          </thead>
          <tbody className="[&>tr:last-child]:border-b-[1.5px] [&>tr:last-child]:border-ink">
            {filtered.map((p) => (
              <tr key={p.id} className="board-row border-b border-rule">
                <td className={cell}>
                  <Link
                    href={`/admin/player/${p.slug}`}
                    className="font-semibold text-ink transition-colors hover:text-accent"
                  >
                    {p.name}
                  </Link>
                </td>
                <td className="py-2 pr-4">
                  {p.position ? (
                    <span className="label-caps text-[13px] text-ink">{p.position}</span>
                  ) : (
                    <span className="text-muted">—</span>
                  )}
                </td>
                <td className={`${cell} hidden text-muted sm:table-cell`}>
                  {p.college ?? "—"}
                </td>
                <td className={`${cell} hidden text-muted md:table-cell`}>
                  {p.year ?? "—"}
                </td>
                <td className={`${cell} hidden text-muted md:table-cell`}>
                  {p.projected_round ?? "—"}
                </td>
                <td className={cell}>
                  {p.hasProfile ? (
                    <span className="label-caps text-[13px] text-grade-great" title="Has profile">
                      ✓<span className="sr-only"> Has profile</span>
                    </span>
                  ) : (
                    <span className="text-muted" title="No profile">
                      —<span className="sr-only"> No profile</span>
                    </span>
                  )}
                </td>
                <td className="py-2 text-right">
                  <div className="flex items-center justify-end gap-2">
                    {!p.hasProfile && (
                      <button
                        type="button"
                        onClick={async () => {
                          setCreatingId(p.id);
                          const result = await createProfile(p.id);
                          if (result?.error) {
                            alert(result.error);
                          } else {
                            window.location.reload();
                          }
                          setCreatingId(null);
                        }}
                        disabled={creatingId === p.id}
                        className="label-caps whitespace-nowrap border border-ink px-2.5 py-1.5 text-[11px] text-ink transition-colors hover:bg-paper-deep disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        {creatingId === p.id ? "…" : "+ Profile"}
                      </button>
                    )}
                    <Link
                      href={`/admin/player/${p.slug}`}
                      className="label-caps border border-rule px-2.5 py-1.5 text-[11px] text-muted transition-colors hover:border-ink hover:text-ink"
                    >
                      Edit
                    </Link>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>

        {filtered.length === 0 && (
          <p className="py-12 text-center font-serif text-lg italic text-muted">
            No players found matching your search.
          </p>
        )}
      </div>
    </div>
  );
}
